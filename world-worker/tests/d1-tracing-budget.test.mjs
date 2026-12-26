import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const actionSource=readFileSync(new URL("../src/turn/execute-action.ts",import.meta.url),"utf8");
const routerSource=readFileSync(new URL("../src/http/world-router.ts",import.meta.url),"utf8");

const worker=readFileSync(new URL("../src/turn/tick.ts",import.meta.url),"utf8");

test("preparation reads don't create expensive D1 action traces",()=>{
  assert.doesNotMatch(worker,/traced\(env\.DB,"recall"/);
  assert.doesNotMatch(worker,/traced\(env\.DB,"perceive"/);
  assert.match(worker,/const recalled=await recallMemories\(env\.DB,Boolean\(urgentNeed\)\)/);
  assert.match(worker,/await recordSight\(env\.DB,position,map\)/);
  assert.match(worker,/const perception = \{\.\.\.map\.modelPerception\(position,land\.length\?32:WORLD_SIZE\)/);
});

test("passive monologue is persisted in journal but not action_trace",()=>{
  assert.doesNotMatch(worker,/traced\(env\.DB,kind,/);
  assert.match(worker,/await log\(env\.DB, d\.action==="REQUEST"\?"request":"thought", d\.monologue,\s*d\.intentionUpdate \? INTENTION_RATIONALE : d\.action\)/);
  assert.match(worker,/await log\(env\.DB, "reply", d\.monologue, `REPLY_TO:/);
});

test("retain live decision and verified tool traces",()=>{
  assert.match(worker,/startTrace\(env\.DB,"decide"/);
  assert.match(worker,/finishTrace\(env\.DB,modelTrace,"completed"/);
  assert.match(actionSource,/startTrace\(env\.DB,"travel"/);
  assert.match(actionSource,/traced\(env\.DB,"inspect"/);
  assert.match(routerSource,/const \[workspace,traces,rate\]=await Promise\.all\(\[documents\(env\.DB\),recentTrace\(env\.DB\),hungerRate\(env\.DB\)\]\)/);
  assert.match(routerSource,/return json\(\{\.\.\.publicSnapshot,documents:workspace,actionTrace:traces,/);
  assert.match(routerSource,/if\(!owner\)return json\(\{\.\.\.publicSnapshot,offline:false\}\)/);
});
