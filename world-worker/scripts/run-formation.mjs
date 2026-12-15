import {readFileSync} from "node:fs";
import {replay} from "./production-replay.mjs";
import {formationArms} from "./goal-formation.mjs";

const [file,capturedAt,arm,mode]=process.argv.slice(2);
if(!formationArms.includes(arm)||!["probe","approved"].includes(mode))throw Error("Invalid study");
const paid=mode==="approved";
if(paid&&(process.env.GITHUB_REF!=="refs/heads/experiment/formation-run-281"||
  process.env.GITHUB_RUN_ATTEMPT!=="1"))throw Error("One approved study only");
try{
  const report=await replay({sql:readFileSync(file,"utf8"),capturedAt,arm,
    decisions:paid?50:1,paidCapPence:paid?5:undefined});
  const {steps,requests,cycles,...summary}=report;
  const closed=cycles.filter(c=>!c.revision&&c.exit==="complete"&&c.evidence.length);
  console.log("STUDY",JSON.stringify({...summary,
    interventions:requests.filter(r=>r.changed).length,verifiedCycles:closed.length,
    firstGoal:cycles[0]?.start??null,goalFree:requests.filter(r=>!r.hasGoal).length,
    maxInput:Math.max(0,...requests.map(r=>r.input??0)),
    meanInput:requests.length?Math.round(requests.reduce((a,r)=>a+(r.input??0),0)/requests.length):null}));
  console.log("CYCLES",arm,JSON.stringify(cycles));
  console.log("STEPS",arm,steps.map(s=>(s.accepted?"":"!")+s.action).join(" "));
  if(report.stop!=="complete"||(!paid&&(report.initialGoal||report.initialQueue||!report.accepted)))process.exitCode=2;
}catch(error){
  console.error("Study stopped",arm,error.name,
    error.message?.match(/no such (?:column|table): [a-zA-Z0-9_.]+/)?.[0]??"private details suppressed");
  process.exitCode=1;
}
