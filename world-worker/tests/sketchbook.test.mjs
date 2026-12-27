import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {importTypeScript} from "./import-typescript.mjs";
const {validateStrokes,beginSketch,beginSketchResult,nextArtworkTitle,drawStrokes,closeSketch}=await importTypeScript(new URL("../src/sketchbook.ts",import.meta.url));
const valid={points:[[0,0],[120,90],[240,180]],color:"#aBcDeF",width:3};
test("accepts bounded hand-specified vectors and canonicalises colours",()=>{
 assert.deepEqual(validateStrokes([valid]),[{...valid,color:"#abcdef"}]);
});
test("rejects malformed, oversized and off-page strokes",()=>{
 for(const payload of [[],Array(9).fill(valid),[{...valid,points:[[0,181],[5,5]]}],
  [{...valid,color:"red"}],[{...valid,width:10}],[{...valid,points:[[0,0]]}],
  [{...valid,points:[[0,0],[Infinity,2]]}]])
  assert.throws(()=>validateStrokes(payload));
});
const migration=readFileSync(new URL("../migrations/017_sketchbook.sql",import.meta.url),"utf8");
const index=readFileSync(new URL("../src/turn/execute-action.ts",import.meta.url),"utf8");
test("drawing is gated by purchase and stored in D1",()=>{
 assert.match(migration,/nimo_sketchbook/);
 assert.match(migration,/nimo_sketches/);
 assert.match(index,/buySketchbookResult\(env.DB,decisionKey\)/);
 assert.match(index,/drawStrokes\(env.DB,call.sketchId,call.strokes\)/);
 assert.match(routerSource,/path === "\/artworks"/);
});
const routerSource=readFileSync(new URL("../src/http/world-router.ts",import.meta.url),"utf8");


/** A fake D1 backend where writes succeed but mutation metadata/RETURNING is
 * unreliable due to revision-history triggers. Reads reflect durable state. */
function sketchDb({stale=false}={}){
 const rows=new Map();
 let nextId=15;
 let active=null;
 return {prepare(sql){
  let params=[];
  return {
   bind(...values){params=values;return this;},
   async run(){
    if(sql.startsWith("INSERT INTO nimo_sketches")){
     active={id:nextId++,title:params[0],intention:params[1],status:"drawing",stroke_count:0,strokes_json:"[]"};
     rows.set(active.id,active);
    }else if(sql.startsWith("UPDATE nimo_sketches SET strokes_json")){
     const row=rows.get(params[2]);
     if(row && row.status==="drawing" && row.stroke_count===params[3]&&!stale){
      row.strokes_json=params[0];row.stroke_count=params[1];
     }
    }else if(sql.startsWith("UPDATE nimo_sketches SET status")){
     const row=rows.get(params[2]);
     if(row && row.status==="drawing" && (row.stroke_count>0||params[3]==="abandoned")&&!stale)row.status=params[0];
    }else throw Error("Unexpected mutation: "+sql);
    return {meta:{changes:2},results:[]};
   },
   async all(){
    if(sql.startsWith("SELECT title FROM nimo_sketches"))return {results:[...rows.values()].map(r=>({title:r.title}))};
    throw Error("Unexpected all query: "+sql);
   },
   async first(){
    if(sql.includes("FROM nimo_sketchbook"))return {id:1};
    if(sql.includes("SELECT id FROM nimo_sketches WHERE status='drawing'"))return active?.status==="drawing"?active:null;
    if(sql.includes("MAX(id)"))return {id:nextId-1};
    if(sql.includes("WHERE id>? AND title=?"))return [...rows.values()].find(r=>r.id>params[0]&&r.title===params[1]&&r.intention===params[2]&&r.status==="drawing")??null;
    if(sql.includes("SELECT id,strokes_json,stroke_count"))return rows.get(params[0])??null;
    if(sql.includes("SELECT stroke_count,strokes_json"))return rows.get(params[0])??null;
    if(sql.includes("SELECT status,stroke_count"))return rows.get(params[0])??null;
    throw Error("Unexpected query: "+sql);
   }
  };
 }};
}
test("new sketch succeeds despite misleading D1 write metadata",async()=>{
 const db=sketchDb();
 assert.match(await beginSketch(db,"Morning tree","Study a nearby tree"),/Started sketch/);
});
test("drawing and finishing verify persisted rows despite audit triggers",async()=>{
 const db=sketchDb();
 await beginSketch(db,"Morning tree","Study a nearby tree");
 assert.match(await drawStrokes(db,15,[valid]),/Added 1 pencil strokes/);
 assert.equal(await closeSketch(db,15,"finished"),"Finished drawing #15");
});
test("a genuine stale sketch update still fails verification",async()=>{
 const db=sketchDb({stale:true});
 await beginSketch(db,"Morning tree","Study a nearby tree");
 await assert.rejects(()=>drawStrokes(db,15,[valid]),/Sketch changed/);
});

test("repeated artwork names gain chronological suffixes and receipts show the saved title",async()=>{
 const db=sketchDb();
 for(const [request,expected] of [["Morning tree","Morning tree"],["Morning tree","Morning tree (2)"],["morning tree","Morning tree (3)"],["Morning tree (2)","Morning tree (4)"],["New tree","New tree"]]){
  const saved=await beginSketchResult(db,request,"Study a nearby tree");
  assert.equal(saved.title,expected);
  assert.ok(saved.message.startsWith("Started sketch: "+expected+"."));
  await closeSketch(db,saved.id,"abandoned");
 }
});
test("title allocation continues beyond gaps and keeps distinct titles and punctuation",async()=>{
 const titles=["A_% tree","A_% tree (4)","A_X tree","Other (2026)"];
 const db={prepare(){return {bind(){return this;},async all(){return {results:titles.map(title=>({title}))};}};}};
 assert.equal(await nextArtworkTitle(db,"A_% tree"),"A_% tree (5)");
 assert.equal(await nextArtworkTitle(db,"A_% tree (2)"),"A_% tree (5)");
 assert.equal(await nextArtworkTitle(db,"New tree"),"New tree");
 assert.equal(await nextArtworkTitle(db,"Other (2026)"),"Other (2026) (2)");
});
