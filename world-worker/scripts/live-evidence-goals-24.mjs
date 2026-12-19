import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {importSnapshot} from "./snapshot-experiment.mjs";
import {replay,allowance} from "./production-replay.mjs";

try{
  const [snapshot,at,flag]=process.argv.slice(2);
  assert.ok(flag==="--offline"||flag==="--paid");
  const offline=flag==="--offline";
  const sql=readFileSync(snapshot,"utf8");
  const source=importSnapshot(sql);
  try{
    const initial=JSON.parse(source.prepare("SELECT state FROM world WHERE id=1").get().state);
    assert.equal(initial.tickCount,12857);
    assert.equal(initial.lastTick,"2026-12-19T21:58:07.618Z");
  }finally{ source.close(); }
  const budget=offline?null:allowance(10);
  const matrix=[];
  for(const arm of ["control","evidence-goals"]){
    const result=await replay({sql,capturedAt:at,arm,decisions:24,resumeAwake:true,
      ...(offline?{respond:(payload,i)=>{
        const context=JSON.parse(payload.input.at(-1).content);
        const enabled=arm==="evidence-goals";
        assert.equal(payload.tools[0].parameters.required.includes("goalOrigin"),enabled);
        if(!enabled)assert.equal(context.goalOpportunities,undefined);
        if(i===1&&enabled&&!context.currentIntention)assert.ok(context.goalOpportunities?.length);
        return {now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},
          next:[],doneWhen:null,...(enabled?{goalOrigin:null}:{})};
      }}:{paidCapPence:10,sharedAllowance:budget})});
    assert.equal(result.initialTickCount,12857);
    assert.equal(result.initialLastTick,"2026-12-19T21:58:07.618Z");
    if(offline)assert.equal(result.stop,"complete");
    matrix.push(result);
    if(["cap","unsettled","unsupported_request"].includes(result.stop))break;
  }
  if(matrix.length===2){
    assert.equal(matrix[0].snapshot,matrix[1].snapshot);
    assert.equal(matrix[0].resumedAt,matrix[1].resumedAt);
  }
  function summarize({requests,steps,...rest}){
    return {...rest,goalChoices:steps.filter(s=>s.newGoal).length,groundedGoalChoices:steps.filter(s=>s.groundedGoal).length,
      goalsCompleted:steps.filter(s=>s.goalResult==="completed").length,goalsStalled:steps.filter(s=>s.goalResult==="stalled").length,
      actionSequence:steps.map(s=>[s.action,s.receipt,...(s.goalResult?[s.goalResult]:[])]),
      usage:{maximumInput:Math.max(0,...requests.map(r=>r.input??0)),input:requests.reduce((n,r)=>n+(r.input??0),0),cached:requests.reduce((n,r)=>n+(r.cached??0),0)}};
  }
  process.stdout.write(JSON.stringify({mode:offline?"scripted":"model",capturedAt:at,capPence:offline?0:10,
    totalMicroGBP:budget?.total??0,matrix:matrix.map(summarize)},null,2)+"\n");
}catch(error){
  // This script must never log private export rows, whole prompts, or model prose.
  console.error(error?.name==="AssertionError"?"Replay safety assertion failed.":"Isolated replay could not finish.");
  process.exitCode=1;
}
