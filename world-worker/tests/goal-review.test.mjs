import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
const {outputFiles}=await build({entryPoints:[new URL("../src/decision/goal-review.ts",import.meta.url).pathname],bundle:true,write:false,platform:"node",format:"esm"});
const {goalReviewTrigger,validateGoalReview}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const state={criteria:"Record a verified contrast.",reviewedAt:10,lastAssessment:null};
const goal="Find a compelling view";
const attempt={tick:11,intentionSince:6,action:"inspect",status:"observed",eventId:42,effect:{kind:"inspection",comparison:"changed"}};
const progress={since:6,attempts:[attempt]};
test("goal assessment starts on evidence or stalled turns, not every action",()=>{
  assert.equal(goalReviewTrigger(goal,state,{...progress,attempts:[]},11),null);
  assert.equal(goalReviewTrigger(goal,state,progress,11),"new_verified_outcome");
  assert.equal(goalReviewTrigger(goal,state,{...progress,attempts:[]},13),"three_attempts_since_review");
  assert.equal(goalReviewTrigger(goal,undefined,progress,11),"define_criteria");
  assert.equal(goalReviewTrigger(null,undefined,progress,11),null);
});
test("a due review cannot be skipped or close on a fabricated citation",()=>{
  const done={doneWhen:null,goalAssessment:{status:"met",nextEvidence:null,evidenceIds:[42]}};
  const ids=new Set([42]);
  assert.throws(()=>validateGoalReview({...done,goalAssessment:null},goal,goal,"new_verified_outcome",state,ids));
  assert.throws(()=>validateGoalReview(done,goal,goal,"new_verified_outcome",state,new Set([123])));
  assert.throws(()=>validateGoalReview({...done,doneWhen:"Change the original criteria"},goal,goal,"new_verified_outcome",state,ids));
  assert.equal(validateGoalReview(done,goal,goal,"new_verified_outcome",state,ids).assessment.status,"met");
});
test("unfinished goals require a concrete missing-evidence field",()=>{
  const v={doneWhen:null,goalAssessment:{status:"unmet",nextEvidence:null,evidenceIds:[42]}};
  assert.throws(()=>validateGoalReview(v,goal,goal,"new_verified_outcome",state,new Set([42])));
  v.goalAssessment.nextEvidence="See if the light changes from another vantage point.";
  assert.equal(validateGoalReview(v,goal,goal,"new_verified_outcome",state,new Set([42])).assessment.status,"unmet");
});
