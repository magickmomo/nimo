import assert from "node:assert/strict";
import {test} from "node:test";
import {fitDecisionRequest,scoreStallTurn} from "../scripts/stall-screen.mjs";

test("token gate preserves the treatment, tool schema and recent evidence when shrinking a request",async()=>{
  const context={recentExperiences:[{id:10,content:"Same scene."}],repetition:{windowDecisions:12},
    needsPercent:{fullness:70},workspace:[{path:"a.txt",revision:1}],
    recentMemories:[{id:1,statement:"x".repeat(400),evidenceIds:[2]}]};
  const source={model:"gpt-6-luna",input:"instructions\n\n"+JSON.stringify(context),tools:[{name:"decide_turn"}]};
  const result=await fitDecisionRequest(source,r=>r===source?6100:5850);
  assert.equal(result.tokens,5850);
  assert.equal(result.trimmed,true);
  assert.deepEqual(result.request.tools,source.tools);
  const sent=JSON.parse(result.request.input.split("\n\n")[1]);
  assert.deepEqual(sent.repetition,context.repetition);
  assert.deepEqual(sent.recentExperiences,context.recentExperiences);
  assert.deepEqual(sent.recentMemories[0].evidenceIds,[2]);
  assert.equal(sent.recentMemories[0].statement.length,150);
  await assert.rejects(fitDecisionRequest(source,()=>6001),/above 6000/);
  await assert.rejects(fitDecisionRequest(source,()=>null),/unavailable/);
});
test("unchanged thoughts and movement are not scored; drawing progress and completion are distinct",()=>{
  const before={strokes:4,plotState:"same"};
  assert.deepEqual(scoreStallTurn({actions:["THINK","TRAVEL_OK","WRITE_JOURNAL"],before,after:before}),[]);
  assert.deepEqual(scoreStallTurn({actions:["SKETCH_DRAWN"],before,after:{...before,strokes:5}}),["sketch_strokes_added"]);
  assert.deepEqual(scoreStallTurn({actions:["SKETCH_FINISHED"],before,after:before}),["SKETCH_FINISHED"]);
  assert.deepEqual(scoreStallTurn({actions:["EAT_OK"],before,after:before,meal:{beforeFullness:60,afterFullness:59}}),[]);
  assert.deepEqual(scoreStallTurn({actions:["EAT_OK"],before,after:before,meal:{beforeFullness:60,afterFullness:75}}),["fullness_up_10"]);
});
