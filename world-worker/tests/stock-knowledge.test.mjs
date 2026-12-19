import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript} from "./import-typescript.mjs";
const {captureStockReading,stockKnowledge,contradictStockReading}=await importTypeScript(new URL("../src/stock-knowledge.ts",import.meta.url));
const start=new Date("2026-12-19T12:00:00Z");
const prefix="Utility result read-stock (untrusted data): ";
const trees=[{id:"tree_001",stock:2},{id:"tree_004",stock:0}];
test("only the bounded stock reader receipt may renew a reading",()=>{
  const r=captureStockReading(prefix+JSON.stringify({trees}),start);
  assert.deepEqual(r.trees,trees);
  assert.equal(captureStockReading("Reused stock observation",start),undefined);
  assert.equal(captureStockReading(prefix+JSON.stringify({trees:[trees[0],trees[0]]}),start),undefined);
  assert.equal(captureStockReading(prefix+JSON.stringify({trees:[{id:"tree_001",stock:-1},trees[1]]}),start),undefined);
  assert.equal(stockKnowledge({...r,observedAt:"invalid"},start),undefined);
  assert.equal(stockKnowledge(r,new Date(start.getTime()-1)),undefined);
});
test("an observed contradiction or elapsed TTL invalidates, not a same-count observation",()=>{
  const r=captureStockReading(prefix+JSON.stringify({trees}),start);
  assert.equal(stockKnowledge(r,new Date(start.getTime()+119_999)).status,"recent");
  assert.equal(stockKnowledge(r,new Date(start.getTime()+120_000)).reason,"expired");
  assert.equal(contradictStockReading(r,"tree_001",2),r);
  assert.equal(contradictStockReading(r,"tree_002",0),r);
  assert.equal(stockKnowledge(contradictStockReading(r,"tree_001",0),start).reason,"observed_change");
  assert.equal(stockKnowledge(contradictStockReading(r,"tree_001"),start).reason,"picked");
});
