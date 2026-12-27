import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript} from "./import-typescript.mjs";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
const {spatialSummary,canvasImage}=await importTypeScript(new URL("../src/decision/drawing-feedback.ts",import.meta.url));
const {artworkPng,inspectArtwork,artworkInspectionAvailable}=await importTypeScript(new URL("../src/artwork-inspection.ts",import.meta.url));
const {quote,budgetFetch,budgetSnapshot}=await importTypeScript(new URL("../src/api-budget.ts",import.meta.url));
const strokes=[{points:[[10,10],[40,10]],color:"#000000",width:4}];
const paper="#ffffff";
test("spatial feedback reflects visible composited marks, location, empty space and undo",()=>{
 const blank=spatialSummary([],paper);
 assert.deepEqual(blank.largestEmptyRect,[0,0,240,180]);
 assert.equal(blank.centre,null);
 const a=spatialSummary(strokes,paper);
 assert.ok(a.quadrantsPct[0]>0);
 assert.deepEqual(a.quadrantsPct.slice(1),[0,0,0]);
 assert.deepEqual(a.centre,[25,10]);
 assert.equal(a.dominantVisibleColours[0][0],"#000000");
 assert.deepEqual(a.recentBounds,[[10,10,40,10]]);
 assert.equal(a.map.split("/").length,9);
 assert.deepEqual(spatialSummary([{...strokes[0],color:paper}],paper),{...blank,recentBounds:[[10,10,40,10]]});
 assert.deepEqual(spatialSummary(strokes,paper),a);
});
test("grid is transient; no mutation of strokes, PNG dimensions or subsequent canvas",async()=>{
 const old=JSON.stringify(strokes),plain=await artworkPng(strokes,paper);
 const grid=await artworkPng(strokes,paper,true);
 assert.notDeepEqual(grid,plain);
 assert.deepEqual(grid.slice(16,24),plain.slice(16,24));
 assert.deepEqual(await artworkPng(strokes,paper),plain);
 assert.equal(JSON.stringify(strokes),old);
});
test("image request is bounded and ledger reserves and settles before/after transport",async t=>{
 const image=await canvasImage(strokes,paper,false);
 const body=JSON.stringify({model:"gpt-6-luna",max_output_tokens:100,input:[{role:"user",content:[{type:"input_text",text:"Canvas"},image]}]});
 const req={body,method:"POST"}, plain=JSON.stringify({model:"gpt-6-luna",max_output_tokens:100,input:"Canvas"});
 assert.ok(quote(body,"cognition").reserve>quote(plain,"cognition").reserve);
 for(const bad of [{...image,image_url:"https://example.com/a.png"},{...image,detail:"high"},{...image,image_url:image.image_url.replace("iVBOR","AAAAA")}]){
  assert.throws(()=>quote(JSON.stringify({model:"gpt-6-luna",max_output_tokens:100,input:[{role:"user",content:[bad]}]}),"cognition"));
 }
 assert.throws(()=>quote(body,"memory"));
 assert.throws(()=>quote(JSON.stringify({model:"gpt-6-luna",max_output_tokens:100,input:[{role:"user",content:[image,image]}]}),"cognition"));
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 const env={DB,API_BUDGET_ENABLED:"true"}, now=new Date("2026-12-15T12:00:00Z");
 let calls=0;
 t.mock.method(globalThis,"fetch",async()=>{
  calls++;
  const before=await budgetSnapshot(DB,now);
  assert.equal(before.dailyMicropounds,quote(body,"cognition").reserve);
  return Response.json({usage:{input_tokens:1000,output_tokens:100}});
 });
 await budgetFetch(env,"cognition","https://api.openai.com/v1/responses",req,now);
 assert.equal((await budgetSnapshot(DB,now)).dailyMicropounds,188);
 await DB.prepare("INSERT INTO api_budget_stop(id,reason) VALUES(1,'test')").run();
 await assert.rejects(budgetFetch(env,"cognition","https://api.openai.com/v1/responses",req,now));
 assert.equal(calls,1);
});
test("finished artwork inspection uses the ledger, settles, refunds coins if blocked, and never pays twice",async t=>{
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 const now=new Date("2026-12-15T12:00:00Z");t.mock.method(globalThis,"Date",class extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return +now;}});
 sqlite.exec("UPDATE vending_state SET coins=30; INSERT INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,CURRENT_TIMESTAMP,'test')");
 for(let id=1;id<=2;id++)sqlite.prepare("INSERT INTO nimo_sketches(id,title,intention,status,stroke_count,strokes_json,paper_color) VALUES(?, ?,'Line','finished',1,?,?)").run(id,id===1?"Test":"Test (2)",JSON.stringify(strokes),paper);
 const env={DB,API_BUDGET_ENABLED:"true",OPENAI_API_KEY:"offline"};
 let calls=0;
 t.mock.method(globalThis,"fetch",async(_url,req)=>{
  calls++;
  const body=JSON.parse(req.body);
  assert.equal(body.input[1].content[1].type,"input_image");
  assert.ok((await budgetSnapshot(DB,now)).dailyMicropounds>0);
  return Response.json({output:[{content:[{type:"output_text",text:"A black line."}]}],usage:{input_tokens:500,output_tokens:50}});
 });
 assert.equal(await artworkInspectionAvailable(env,now),true);
 assert.match(await inspectArtwork(env,1),/10 coins spent/);
 assert.equal(sqlite.prepare("SELECT coins FROM vending_state").get().coins,20);
 assert.match(await inspectArtwork(env,1),/already inspected/);
 assert.equal(calls,1);
 assert.equal((await budgetSnapshot(DB,now)).dailyMicropounds,350);
 await DB.prepare("INSERT INTO api_budget_stop(id,reason) VALUES(1,'test')").run();
 assert.equal(await artworkInspectionAvailable(env,now),false);
 await assert.rejects(inspectArtwork(env,2),/safety stop/);
 assert.equal(calls,1);
 assert.equal(sqlite.prepare("SELECT coins FROM vending_state").get().coins,20);
 assert.equal(sqlite.prepare("SELECT status FROM nimo_artwork_inspections WHERE sketch_id=2").get().status,"failed");
});
