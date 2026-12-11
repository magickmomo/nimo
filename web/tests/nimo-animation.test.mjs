import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source=readFileSync(new URL("../app/world/nimo-animation.ts",import.meta.url),"utf8");
const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
const {interactionHeading,INTERACTION_LOOK_MS,nimoHeading,nimoBlink}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
const route=[{x:2,y:2},{x:3,y:2},{x:3,y:3},{x:2,y:3},{x:2,y:2}];

test("Nimo faces all four direction vectors and keeps the last one at arrival",()=>{
  assert.equal(nimoHeading(route,.6,true),Math.PI/2);
  assert.equal(nimoHeading(route,1.5,true),0);
  assert.equal(nimoHeading(route,2.5,true),-Math.PI/2);
  assert.equal(nimoHeading(route,3.5,true),Math.PI);
  assert.equal(nimoHeading(route,4,false),Math.PI);
  assert.equal(nimoHeading(route.slice(0,3),2,false),0);
});
test("a paused walk keeps its direction; a route that hasn't moved provides no heading",()=>{
  assert.equal(nimoHeading(route,1.4,false),0);
  assert.equal(nimoHeading(route,1,false),Math.PI/2);
  assert.equal(nimoHeading(route,0,false),undefined);
  assert.equal(nimoHeading([],0,false),undefined);
});
test("blinks are brief and disabled with reduced motion",()=>{
  assert.equal(nimoBlink(1,false),false);
  assert.equal(nimoBlink(2.47,false),true);
  assert.equal(nimoBlink(2.47,true),false);
  assert.equal(nimoBlink(2.62,false),false);
});

test("recent interactions face the exact target in eight directions, independently of the last walk",()=>{
  const from={x:3,y:3},now=Date.parse("2026-12-11T11:30:00Z"),at=new Date(now-500).toISOString();
  for(const [dx,dy,angle] of [[0,1,0],[1,1,Math.PI/4],[1,0,Math.PI/2],[1,-1,3*Math.PI/4],
    [0,-1,Math.PI],[-1,-1,-3*Math.PI/4],[-1,0,-Math.PI/2],[-1,1,-Math.PI/4]]) {
    assert.equal(interactionHeading({from,target:{x:from.x+dx,y:from.y+dy},at},from,now,true),angle);
  }
  const look={from,target:{x:4,y:3},at};
  assert.equal(interactionHeading(look,from,now,true,{x:4,z:4}),Math.PI/4);
  assert.equal(nimoHeading(route,4,false),Math.PI);
});

test("expired or stale interactions and same-tile interactions never override another pose",()=>{
  const from={x:3,y:3},now=Date.parse("2026-12-11T11:30:00Z");
  const look={from,target:{x:2,y:2},at:new Date(now).toISOString()};
  assert.equal(interactionHeading(look,from,now,false),undefined);
  assert.equal(interactionHeading(look,from,now+INTERACTION_LOOK_MS,true),undefined);
  assert.equal(interactionHeading(look,from,now-1,true),undefined);
  assert.equal(interactionHeading(look,{x:2,y:3},now,true),undefined);
  assert.equal(interactionHeading({...look,target:from},from,now,true),undefined);
});
