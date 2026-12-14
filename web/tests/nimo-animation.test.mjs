import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source=readFileSync(new URL("../app/world/nimo-animation.ts",import.meta.url),"utf8");
const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
const {nimoHeading,nimoBlink,nimoRouteGlance,nimoWeightShift}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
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

test("anticipate the known route destination and settle weight shift back to neutral",()=>{
 assert.equal(nimoRouteGlance([{x:3,y:3},{x:4,y:3},{x:4,y:4}]),Math.PI/4);
 assert.equal(nimoRouteGlance([]),undefined);
 assert.equal(nimoWeightShift(0,true),0);
 assert.equal(nimoWeightShift(4.3,false),0);
 assert.ok(Math.abs(nimoWeightShift(4.3,true)-.027)<1e-8);
 assert.equal(nimoWeightShift(7,true),0);
});