import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript} from "./import-typescript.mjs";
const {mealActionOutcome}=await importTypeScript(new URL("../src/turn/action-outcome.ts",import.meta.url));
test("meal evidence preserves harmful, neutral and boundary-limited measurements",()=>{
 for(const [item,before,after,delta,censored] of [
  ["red",62.03,44.03,-18,false],["blue",41,41,0,false],["amber",96,100,4,true],
 ]){
  const o=mealActionOutcome(item,before,after,censored);
  assert.equal(o.target,item);
  assert.deepEqual(o.changes,[{metric:"fullness",before,after,delta,censored}]);
 }
});
