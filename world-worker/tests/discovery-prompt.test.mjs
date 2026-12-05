import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const actionSource=readFileSync(new URL("../src/turn/execute-action.ts",import.meta.url),"utf8");

const worker=readFileSync(new URL("../src/turn/tick.ts",import.meta.url),"utf8");
const decision=readFileSync(new URL("../src/decision/decide.ts",import.meta.url),"utf8");
const prompt=decision.split("const system = \`")[1]?.split("\`;")[0]??"";

test("world prompt does not give away the garden and economy",()=>{
  assert.ok(prompt.length>100);
  assert.doesNotMatch(prompt,/A small allotment, well and general store exist/i);
  assert.doesNotMatch(prompt,/Planting consumes a seed packet/i);
  assert.doesNotMatch(prompt,/general store purchases|vending machine sells seed packets/i);
  assert.match(prompt,/Learn from perception, verified outcomes and memories/);
  assert.match(prompt,/curiosity is a soft motivation/);
  assert.match(prompt,/never prohibits productive routines or overrides essential needs/);
});

test("garden interactions and visibility-constrained context are retained",()=>{
  assert.match(worker,/gardenSnapshot\(env.DB/);
  assert.match(decision,/garden\.plots\.filter\(p=>perception\.visibleTiles/);
  assert.match(worker,/buildActionMenu\(/);
  assert.match(actionSource,/call.name === "take_can"/);
});
