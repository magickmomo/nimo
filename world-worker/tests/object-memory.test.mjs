import assert from "node:assert/strict";
import { test } from "node:test";
import { importTypeScript } from "./import-typescript.mjs";

const {compareObservations}=await importTypeScript(new URL("../src/memory/object-memory.ts",import.meta.url));

test("first inspection is explicitly first rather than changed",()=>{
  assert.deepEqual(compareObservations(null,{kind:"shrub",blocksMovement:true}),
    {comparison:"first",changedProperties:[]});
});
test("repeated identical observations are unchanged",()=>{
  const props={kind:"shrub",blocksMovement:true,position:{x:3,y:6}};
  assert.deepEqual(compareObservations(props,structuredClone(props)),
    {comparison:"unchanged",changedProperties:[]});
});
test("only actually changed observable properties are reported",()=>{
  assert.deepEqual(compareObservations(
    {kind:"shrub",colour:"green",blocksMovement:true},
    {kind:"shrub",colour:"yellow",blocksMovement:true}),
    {comparison:"changed",changedProperties:["colour"]});
});
