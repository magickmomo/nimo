// Run one arm per process. Private evidence is encrypted locally before export.
import {readFileSync,writeFileSync} from "node:fs";
import {parseArgs} from "node:util";
import {replay,allowance} from "./production-replay.mjs";
import {arms} from "./goal-auditor.mjs";
import {seal} from "./snapshot-envelope.mjs";

try{
  const {values:v}=parseArgs({options:Object.fromEntries(
    ["snapshot","at","arm","public-key","trace","paid-cap-pence","decisions"].map(key=>[key,{type:"string"}]))});
  if(v.arm!=="all"&&!arms.includes(v.arm))throw Error("Invalid arm");
  const paid=v["paid-cap-pence"]!==undefined;
  const key=readFileSync(v["public-key"]);
  seal(Buffer.from("probe"),key);
  const sql=readFileSync(v.snapshot,"utf8");
  const opts={sql,capturedAt:v.at};
  // Do not erase an active goal, queue, sleep period or visitor to start a trial.
  const probe=await replay({...opts,decisions:1});
  if(probe.initialGoal||probe.initialQueue||probe.stop!=="complete"||probe.accepted!==1)
    throw Error("Snapshot unsuitable");
  const sharedBudget=paid&&v.arm==="all"?allowance(Number(v["paid-cap-pence"])):undefined;
  for(const arm of v.arm==="all"?arms:[v.arm]){
    const report=await replay({...opts,arm,sharedBudget,decisions:Number(v.decisions??50),
      paidCapPence:paid?Number(v["paid-cap-pence"]):undefined,
      privateTrace:rows=>writeFileSync(v.arm==="all"?v.trace+"."+arm+".sealed":v.trace,seal(Buffer.from(JSON.stringify(rows)),key),{mode:0o600,flag:"wx"})});
    const {steps,requests,cycles,...summary}=report;
    console.log("STUDY",JSON.stringify({...summary,
      maxInput:Math.max(0,...requests.map(r=>r.input??0)),
      meanInput:requests.length?Math.round(requests.reduce((a,r)=>a+(r.input??0),0)/requests.length):null}));
    console.log("CYCLES",arm,JSON.stringify(cycles));
    console.log("STEPS",arm,steps.map(s=>(s.accepted?"":"!")+s.action).join(" "));
    if(report.stop!=="complete")process.exitCode=2;
    if(report.stop==="cap")break;
  }
}catch(error){
  console.error("Study stopped",error.message==="Snapshot unsuitable"?"ineligible snapshot":"private details suppressed");
  process.exitCode=1;
}
