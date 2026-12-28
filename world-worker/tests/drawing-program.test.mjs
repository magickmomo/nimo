import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {importTypeScript} from "./import-typescript.mjs";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {drawingFixture,capturedAt} from "../scripts/drawing-replay-fixture.mjs";
import {replay} from "../scripts/production-replay.mjs";

const {compileDrawingProgram}=await importTypeScript(new URL("../src/decision/drawing-program.ts",import.meta.url));
const {drawProgram,drawStrokes,undoSketchStroke,sketchbookSnapshot,sketchbookPage,closeSketch,beginSketchResult}=await importTypeScript(new URL("../src/sketchbook.ts",import.meta.url));
const {artworkPng}=await importTypeScript(new URL("../src/artwork-inspection.ts",import.meta.url));
const flower="at 120 60 1 0\nlet radius 15\nstyle #df92a8 2 1\nrepeat 6 0 0 60\nellipse 0 -18 8 $radius\nend\nstyle #d6ad50 1 1\nellipse 0 0 7 7";
const stem="relative petals 0 0 1 0\nstyle #41663c 6 1\ntaper 0 12 -14 40 12 65 0 90\nhatch -12 83 10 4 3";
test("bounded procedural geometry is deterministic, variable-driven and rotated",()=>{
 const first=compileDrawingProgram(flower);
 assert.equal(first.marks.length,7);
 assert.deepEqual(compileDrawingProgram(flower),first);
 assert.notDeepEqual(first.marks[0].points,first.marks[1].points);
 assert.ok(first.marks.every(m=>m.points.length===24&&m.shape==="polygon"));
 for(const bad of ["at 5 5 1 0\nfetch https://example.com","at 0 0 1 0\nline -20 0 20 0",
  "at 100 100 1 0\nrepeat 16 0 0 0\nrepeat 16 0 0 0\nline 0 0 5 5\nend\nend",
  "at 100 100 1 0\nline $missing 1 2 3","at 5 5 1 0\nrepeat 2 0 0 0\nline 0 0 2 2",
  "at 100 100 1 0\nstyle #ffffff 200 1\nline 0 0 2 2","at 5 5 1 0\nellipse 0 0 0 0"])
  assert.throws(()=>compileDrawingProgram(bad));
});
test("persist groups, replace in original layer, preserve freehand, reuse and hide source",async t=>{
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 sqlite.exec("INSERT INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,CURRENT_TIMESTAMP,'test')");
 const page=await beginSketchResult(DB,"Study","A flower");
 const id=page.id;
 const raw=()=>sqlite.prepare("SELECT strokes_json FROM nimo_sketches WHERE id=?").get(id).strokes_json;
 await drawProgram(DB,id,"petals",flower);
 await drawStrokes(DB,id,[{points:[[4,4],[6,8]],color:"#333333",width:1}]);
 const legacy=JSON.parse(raw()).at(-1);
 await drawProgram(DB,id,"stem",stem);
 const saved=raw();
 assert.throws(()=>compileDrawingProgram("at 0 0 1 0\nline -1 -1 3 3"));
 await assert.rejects(drawProgram(DB,id,"petals","transform 0 0 1 0"),/outside/);
 assert.equal(raw(),saved);
 await drawProgram(DB,id,"petals","transform 130 65 1 0");
 const revised=JSON.parse(raw());
 assert.equal(revised[0].programGroup,"petals");
 assert.deepEqual(revised[7],legacy);
 assert.equal(revised[8].programGroup,"stem");
 assert.match(revised[0].programSource,/^at 130 65/);
 assert.equal((await sketchbookSnapshot(DB,true,false,true)).active.strokes[0].programSource,revised[0].programSource);
 assert.doesNotMatch(JSON.stringify(await sketchbookSnapshot(DB,true)),/programSource|programGroup/);
 assert.doesNotMatch(JSON.stringify(await sketchbookPage(DB)),/programSource|programGroup/);
 assert.deepEqual(await artworkPng(revised),await artworkPng((await sketchbookSnapshot(DB,true)).active.strokes));
 const same=raw();await assert.rejects(drawProgram(DB,id,"petals","transform 130 65 1 0"),/unchanged/);assert.equal(raw(),same);
 const read=await drawProgram(DB,id,"petals","read");assert.equal(read.read,true);assert.doesNotMatch(read.message,/style/);
 await undoSketchStroke(DB,id);
 assert.equal(JSON.parse(raw()).length,8);
 assert.equal(JSON.parse(raw()).some(m=>m.programGroup==="stem"),false);
 await closeSketch(DB,id,"finished");
 await assert.rejects(drawProgram(DB,id,"petals","remove"),/not active/);
 const other=(await beginSketchResult(DB,"Study 2","Reuse a technique")).id;
 assert.match((await drawProgram(DB,other,"unused","list "+id)).message,/petals/);
 await drawProgram(DB,other,"new-petals","copy "+id+" petals 100 50 .8 10");
 const copied=(await sketchbookSnapshot(DB,true,false,true)).active.strokes;
 assert.equal(copied.length,7);
 assert.match(copied[0].programSource,/^at 100 50 .8 10/);
 await drawProgram(DB,other,"new-petals","remove");
 assert.equal((await sketchbookSnapshot(DB,true)).active.stroke_count,0);
});
test("limits are all-or-nothing, even with 159 prior marks",async t=>{
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 sqlite.exec("INSERT INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,CURRENT_TIMESTAMP,'test')");
 const id=(await beginSketchResult(DB,"Full","Limit")).id;
 const old=JSON.stringify(Array.from({length:159},()=>({points:[[1,1],[2,2]],color:"#333333",width:1})));
 sqlite.prepare("UPDATE nimo_sketches SET strokes_json=?,stroke_count=159 WHERE id=?").run(old,id);
 await assert.rejects(drawProgram(DB,id,"petals",flower),/160/);
 assert.equal(sqlite.prepare("SELECT strokes_json FROM nimo_sketches WHERE id=?").get(id).strokes_json,old);
});
const config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
const choice=(operation,extra={})=>({now:{choice:{action:"sketch",operation,target:1,...extra},goal:null,intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null});
const review=choice("review");
function ctx(p){const user=Array.isArray(p.input)?p.input.findLast(m=>m.role==="user").content:null;
 return JSON.parse(Array.isArray(user)?user[0].text:user??p.input.slice(p.input.indexOf("\n\n{")+2));}
test("real actor loop exposes program only when enabled, commits, reads, revises, reviews with image and finishes",async()=>{
 for(const fuller of [false,true]){
  const sql=drawingFixture({fuller}),baseline=[],candidate=[];
  const control=await replay({sql,capturedAt,decisions:1,arm:"drawing-visual",testConfig:config,respond:p=>{baseline.push(p);return review;}});
  assert.equal(control.stop,"complete");
  assert.ok(!JSON.stringify(baseline[0].tools).includes('"program"'));
  const actions=[choice("program",{group:"petals",source:flower}),choice("program",{group:"stem",source:stem}),choice("program",{group:"petals",source:"read"}),choice("program",{group:"petals",source:"transform 110 62 1 0"}),review,choice("finish",{status:"finished"})];
  const report=await replay({sql,capturedAt,decisions:6,arm:"drawing-visual",testConfig:config.replace('DRAWING_PROGRAM_ENABLED = "false"','DRAWING_PROGRAM_ENABLED = "true"'),respond:(p,n)=>{candidate.push(p);return actions[n-1];}});
  assert.equal(report.stop,"complete",JSON.stringify(report));assert.equal(report.rejected,0,JSON.stringify(report));
  assert.equal(report.drawing.actionFailures,0,JSON.stringify(report));
  assert.equal(report.drawing.finalStatus,"finished");
  assert.equal(report.drawing.finalStrokes,16);
  assert.ok(ctx(candidate[0]).sketchbook.active.program.includes("repeat"));
  assert.equal(ctx(candidate[1]).sketchbook.active.groups[0][0],"petals");
  assert.equal(ctx(candidate[3]).sketchbook.active.groupSource,flower);
  assert.equal(ctx(candidate[4]).sketchbook.active.groups[0][2],"at 110 62 1 0");
  const canvas=candidate[4].input.at(-1).content;
  assert.ok(Array.isArray(canvas)&&canvas.some(c=>c.type==="input_image"));
  assert.ok(candidate[5].input.at(-1).content.some(c=>c.text?.includes("transient dashed grid")));
  console.log("Procedural drawing text bytes, actual image transport (fuller="+fuller+")",control.requests.map(r=>r.textBytes),report.requests.map(r=>r.textBytes));
  if(process.env.NIMO_TOKENIZER){
   const {getEncoding}=await import(pathToFileURL(process.env.NIMO_TOKENIZER));
   const encoder=getEncoding("o200k_base");
   const tokens=p=>encoder.encode(JSON.stringify(p,(_k,v)=>v?.type==="input_image"?{type:v.type,detail:v.detail}:v)).length;
   const estimates=candidate.map(tokens);
   console.log("Offline text-token estimate (excludes image tokens, fuller="+fuller+")",baseline.map(tokens),estimates);
   assert.ok(Math.max(...baseline.map(tokens),...estimates)<=6000,"Text-only estimate exceeds decision ceiling in either arm");
  }
 }
});

test("matched program replay uses identical snapshot and changes only program availability",async()=>{
 const {compare}=await import("../scripts/production-replay.mjs");
 const sql=drawingFixture({fuller:true});
 const report=await compare({sql,capturedAt,decisions:2,respond:(p,n)=>n===2?choice("finish",{status:"finished"}):ctx(p).sketchbook.active.program?choice("program",{group:"petals",source:flower}):review},"drawing-program");
 assert.equal(report.comparable,false,"scripted choices cannot prove artistic quality");
 assert.equal(report.arms[0].snapshot,report.arms[1].snapshot);
 assert.equal(report.arms[0].drawing.initialPage.groups,0);
 assert.equal(report.arms[1].drawing.initialPage.groups,1);
 assert.equal(report.arms[1].drawing.initialPage.programChanges,1);
 assert.equal(report.arms[0].drawing.finalStatus,"finished");
 assert.equal(report.arms[1].drawing.finalStatus,"finished");
 for(const cap of [0,1,3,102])await assert.rejects(compare({paidCapPence:cap},"drawing-program"),/even positive/);
});
