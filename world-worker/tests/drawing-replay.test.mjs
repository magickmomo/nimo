import assert from "node:assert/strict";
import {test} from "node:test";
import {compare} from "../scripts/production-replay.mjs";
import {drawingFixture,capturedAt} from "../scripts/drawing-replay-fixture.mjs";
const moves=[
 {action:"sketch",operation:"review",target:1},
 {action:"sketch",operation:"undo",target:1},
 {action:"sketch",operation:"draw",target:1,strokes:[{points:[[30,110],[35,55]],color:"#193155",width:6,media:"pencil",shape:"line"},{media:"pencil",color:"#334455",width:1,opacity:.5,geometry:{shape:"ellipse",points:[[40,40],[80,80]]}},{media:"eraser",color:"#000000",width:5,opacity:null,geometry:{shape:"line",points:[[48,55],[58,55]]}}]},
 {action:"sketch",operation:"finish",target:1,status:"finished"},
 {action:"remember",text:"Offline probe"},
];
test("same four-arm scripted fixture verifies drawing guidance, spatial feedback and grid image transport",async()=>{
 for(const fuller of [false,true]){
  const seen=[],art=[];
  const report=await compare({sql:drawingFixture({fuller}),capturedAt,decisions:5,respond:(p,n)=>{
   const user=Array.isArray(p.input)?p.input.findLast(m=>m.role==="user").content:null;
   const ctx=JSON.parse(Array.isArray(user)?user[0].text:user??p.input.slice(p.input.indexOf("\n\n{")+2));
   seen.push({n,active:ctx.sketchbook.active,images:Array.isArray(user)?user.filter(c=>c.type==="input_image"):[],grid:Array.isArray(user)&&user.some(c=>c.text?.includes("transient dashed grid")),schema:JSON.stringify(p.tools)});
   const move=moves[n-1];
   return {now:{choice:move,goal:null,intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null};
  },artworkSink:(_arm,d)=>art.push(d)},"drawing-feedback");
  assert.equal(report.comparable,false,"scripted probes cannot establish behaviour");
  assert.equal(report.arms.length,4);
  assert.equal(new Set(report.arms.map(a=>a.snapshot)).size,1);
  for(const a of report.arms){
   assert.equal(a.stop,"complete",JSON.stringify(a));
   assert.deepEqual([a.drawing.reviews,a.drawing.undos,a.drawing.draws,a.drawing.finalStatus],[1,1,1,"finished"]);
   assert.equal(a.microGBP,null);
  }
  assert.equal(seen.length,20);
  const byArm=Array.from({length:4},(_,i)=>seen.slice(i*5,i*5+5));
  assert.ok(!byArm[0][0].active.drawingGuidance);
  assert.ok(byArm[1][0].active.drawingGuidance&&!byArm[1][0].active.spatial);
  assert.ok(byArm[2][0].active.spatial&&!byArm[2][0].images.length);
  assert.ok(byArm[3][0].images.length===1&&!byArm[3][0].grid);
  assert.ok(byArm[3][1].images.length===1&&byArm[3][1].grid);
  assert.equal(byArm[3][4].images.length,0);
  assert.ok(byArm.every(a=>!a[4].active));
  assert.ok(byArm.every(a=>a[0].schema===byArm[0][0].schema));
  assert.ok(art.every(a=>a.strokes_json===art[0].strokes_json));
  console.log("Matched scripted drawing request text bytes (fuller="+fuller+")",report.arms.map(a=>({arm:a.arm,bytes:a.requests.map(r=>r.textBytes),images:a.drawing.images})));
 }
});
test("drawing replay enforces a split cap no greater than one pound",async()=>{
 for(const paidCapPence of [1,99,104,0])await assert.rejects(compare({paidCapPence},"drawing-feedback"),/multiple of four/);
});
