import assert from "node:assert/strict";
import {test} from "node:test";
import {score} from "../scripts/three-way-planner-score.mjs";
const step=(turn,action,events,extra={})=>({turn,action,events,fullness:50,...extra});
test("double closure is one episode; renamed goals, failed writes and travel are not follow-through",()=>{
  const rows=[step(1,"hang_artwork",["GALLERY_ARTWORK_HUNG"],{closed:"completed",planClosed:true}),
    step(1,"write_code_draft",["TERMINAL_DRAFT_SAVED"]), // queued before closure
    step(2,"travel_to",["TRAVEL_OK"]),
    step(3,"write_code_draft",["WRITE_ERROR"],{failed:true,fullness:10}),
    step(4,"hang_artwork",["GALLERY_ARTWORK_HUNG"]),
    step(5,"remember",["PROJECT_NOTES_EDITED"]),
    step(6,"write_code_draft",["TERMINAL_DRAFT_SAVED"])];
  const scored=score(rows,[{status:"ok",cost:200},{status:"model_error",cost:300}],[{cost:100}]);
  assert.equal(scored.verifiedActorClosures,1);
  assert.equal(scored.verifiedPlanClosures,1);
  assert.equal(scored.uniqueClosureSteps,1);
  assert.equal(scored.followThrough,1);
  assert.equal(scored.episodes[0].nextDifferentTurn,6);
  assert.equal(scored.failedActions,1);
  assert.equal(scored.decisionErrors,1);
  assert.equal(scored.criticalFullnessSteps,1);
  assert.equal(scored.costPerClosureMicroGBP,600);
  assert.equal(score(rows.slice(0,-1),[],[]).followThrough,0);
  assert.equal(score(rows.slice(0,-1),[],[]).unobservedAfterClosure,1);
  const abandoned=score([step(1,"rest",["RESTED"],{planClosed:true}),
    step(2,"finish_sketch",["SKETCH_FINISHED"],{abandonedSketch:true})],[],[]);
  assert.equal(abandoned.followThrough,0);
});
