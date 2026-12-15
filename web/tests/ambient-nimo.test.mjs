import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";

const source=readFileSync(new URL("../app/world/ambient-nimo.ts",import.meta.url),"utf8");
const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
const {createAmbientMotion,ambientScene}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
const anchor=Object.freeze({x:4,y:4});
const scene=ambientScene(anchor,21,false,[],[],false);

test("ambient steps stay on the same tile, with quiet pauses and no accumulated drift",()=>{
  for(let tick=1;tick<100;tick++){
    const frame=createAmbientMotion();
    for(let i=0;i<1200;i++){
      const pose=frame({...scene,tick},i/10,.4);
      assert.ok(Math.hypot(pose.x,pose.z)<=.340001);
      if(i<200)assert.equal(pose.yaw,0);
      assert.equal(Math.round(anchor.x+pose.x),anchor.x);
      assert.equal(Math.round(anchor.y+pose.z),anchor.y);
    }
  }
});

test("the same inputs reproduce the same motions at different frame rates",()=>{
  const a=createAmbientMotion(),b=createAmbientMotion();
  let moved=false;
  for(let i=0;i<2400;i++){
    const pose=a(scene,i/20,.7);
    if(i%4===0)assert.deepEqual(pose,b(scene,i/20,.7));
    if(Math.abs(pose.step)>.05)moved=true;
  }
  assert.ok(moved);
});

test("flower, bench and gallery poses use real nearby scenery",()=>{
  const context=ambientScene(anchor,10,false,[{kind:"garden_nook",x:5,y:4},{kind:"gallery_wall",x:3,y:4}],
    [{x:4,y:5,blooms:2},{x:5,y:4,blooms:0},{x:12,y:3,blooms:1}],true);
  assert.deepEqual(context.nearby.map(x=>x.kind),["bench","art","flower"]);
  const frame=createAmbientMotion();
  const poses=Array.from({length:900},(_,i)=>frame(context,i,0));
  assert.ok(poses.some(p=>p.sit>.9));
  assert.ok(poses.some(p=>p.dip>.9));
  assert.ok(poses.some(p=>p.tilt<-.1));
});

test("decisions ease home and real journeys, sleep and reduced motion clear all offsets",()=>{
  const frame=createAmbientMotion();
  let t=0;
  while(t<200&&Math.abs(frame(scene,t,0).step)<.03)t+=.1;
  assert.ok(t<200);
  const prior=frame(scene,t,0);
  const pending={...scene,considering:true};
  assert.deepEqual(frame(pending,t,0),prior);
  const pose=frame(pending,t+.5,0);
  assert.equal(pose.x,0);
  assert.equal(pose.z,0);
  assert.ok(pose.tilt<0);
  assert.ok(Object.values(frame(undefined,t+.55,0)).every(x=>x===0));
});
