// Three independent paired-condition arms, on private copies of one snapshot.
// Each gets exactly one third of the explicit cap, with no reallocations.
// No provider requests happen at zero cap. No live binding or DB writes.
import {readFileSync} from "node:fs";
import {parseArgs} from "node:util";
import {pathToFileURL} from "node:url";
import {outputText,saveEncryptedReport} from "./cognitive-private-report.mjs";
import {replay} from "./production-replay.mjs";
import {prepare,reservation,usageNumbers,usageCharge,providerTransport} from "./cognitive-model-replay.mjs";

export const configurations=[
 {name:"luna-control",plannerModel:"gpt-6-luna",memoryModel:"gpt-6-luna"},
 {name:"ember-planning",plannerModel:"meta/muse-ember-1.1",memoryModel:"gpt-6-luna"},
 {name:"ember-memory",plannerModel:"gpt-6-luna",memoryModel:"meta/muse-ember-1.1"}
];
const plannerStub={candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],
 selected:{type:"interest",goal:"Inspect an object",why:"Learn about the garden",successCriteria:["An inspection succeeds"],firstStep:"Travel to an object",completionProof:null}};
export function auxiliaryTransport(send,onOutput){
 return async (original,kind,model,budget)=>{
   const payload=prepare(original,kind,model,4000);
   const reserve=reservation(payload,kind);
   if(!budget)return {data:kind==="planning"?{status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify(plannerStub)}]}]}:
    {choices:[{finish_reason:"stop",message:{content:JSON.stringify({reviewSummary:"Offline probe",memories:[]})}}]},metrics:{offline:true,maxOutput:payload.max_output_tokens??payload.max_completion_tokens}};
   if(typeof send!=="function")throw Error("Explicit transport required");
   if(!budget.reserve(reserve))throw Object.assign(Error("Insufficient allowance"),{code:"cap"});
   const start=performance.now();
   const data=await send(payload,kind);
   onOutput?.({kind,model,rawOutput:outputText(data,kind),finishReason:data.choices?.[0]?.finish_reason??data.status??null});
   const {input,output,cached,reasoning,details}=usageNumbers(data);
   const charged=usageCharge(model,input,output,details);
   budget.settle(charged);
   return {data,metrics:{input,output,cached,reasoning,chargedMicroGBP:charged,maxOutput:payload.max_output_tokens??payload.max_completion_tokens,elapsedMs:Math.round(performance.now()-start)}};
 };
}
function summarize(run,config){
 const t=run.cognitiveTrial;
 return {name:config.name,plannerModel:config.plannerModel,memoryModel:config.memoryModel,
   snapshot:run.snapshot,settings:run.settings,stop:run.stop,requested:run.requested,decisions:run.decisions,simulatedSeconds:run.simulatedSeconds,
   accepted:run.accepted,failedActions:run.steps.filter(s=>!s.accepted).length,modelRejections:run.rejected,
   distinctActions:run.distinctActions,actionCounts:run.counts,repeatedActions:run.repeated,longestRun:run.longestRun,
   intentionTransitions:run.goals,plannedPursuits:run.plans.length,proofPlans:t.proofPlans,
   completedPursuits:run.pursuitClosures.filter(x=>x.status==="completed").length,
   expiredPursuits:run.pursuitClosures.filter(x=>x.status==="expired").length,
   finishedArtifacts:t.finishedArtifacts,receiptCounts:t.receiptCounts,memoryBatches:t.memoryBatches,memoryProposals:t.memoryProposals,
   memoryRejected:t.memoryRejected,memoryScanned:t.memoryScanned,learnedOrRevised:t.learnedOrRevised,recalledLearnedOrRevised:t.recalledLearnedOrRevised,
   recallTurns:t.recallTurns,recallAccepted:t.recallAccepted,initialMemoryCount:t.initialMemoryCount,finalMemoryCount:t.finalMemoryCount,
   plannerCalls:run.plannerCalls,memoryCalls:t.memoryCalls,actorCalls:run.requests.filter(r=>Number.isSafeInteger(r.microGBP)).length,
   actorMicroGBP:run.requests.reduce((n,r)=>n+(r.microGBP??0),0),microGBP:run.microGBP};
}
export async function compareCognition({sql,capturedAt,capPence=0,decisions=60,send,respond,testConfig,onOutputs}){
 if(!Number.isSafeInteger(capPence)||capPence<0||capPence>21||capPence%3!==0||
   !Number.isSafeInteger(decisions)||decisions<1||decisions>72)throw Error("Invalid trial cap or decisions");
 if(capPence&&(!send||respond))throw Error("Paid trial requires real transport");
 const arms=[],outputs=[];
 for(const config of configurations){
   const r=await replay({sql,capturedAt,decisions,arm:"hourly-pursuit",hourlyCadence:true,resumeCopy:true,resumeAwake:true,
     paidCapPence:capPence?capPence/3:undefined,respond,testConfig,cognitiveTrial:{...config,auxiliary:auxiliaryTransport(send,output=>{outputs.push({arm:config.name,...output});onOutputs?.({outputs});})}});
   arms.push(summarize(r,config));
 }
 return {format:"nimo-cognitive-behavior-v1",mode:capPence?"paid":"scripted",capPence,perArmPence:capPence/3,
   memoryOutputLimit:4000,actor:"gpt-6-luna low",
   comparable:arms.every(a=>a.stop==="complete"&&a.decisions===decisions&&a.snapshot===arms[0].snapshot&&a.settings===arms[0].settings),
   totalMicroGBP:capPence?arms.reduce((n,a)=>n+a.microGBP,0):null,arms};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {values}=parseArgs({options:{snapshot:{type:"string"},at:{type:"string"},cap:{type:"string",default:"0"},decisions:{type:"string",default:"60"},"encrypted-report":{type:"string"}}});
 const log=console.log.bind(console);
 try{
   const cap=Number(values.cap),decisions=Number(values.decisions);
   if(!values.snapshot||!values.at)throw Error("Snapshot and time required");
   const sql=readFileSync(values.snapshot,"utf8");
   const send=cap?providerTransport({openaiKey:process.env.OPENAI_API_KEY,cloudflareKey:process.env.CLOUDFLARE_AI_API_TOKEN||process.env.CLOUDFLARE_API_TOKEN,accountId:process.env.CLOUDFLARE_ACCOUNT_ID}):undefined;
   if(cap&&values["encrypted-report"])saveEncryptedReport(values["encrypted-report"],{outputs:[]});
   const report=await compareCognition({sql,capturedAt:values.at,capPence:cap,decisions,send,onOutputs:values["encrypted-report"]?report=>saveEncryptedReport(values["encrypted-report"],report):undefined});
   log(JSON.stringify(report,null,2));
 }catch{process.exitCode=1;log(JSON.stringify({status:"behavior_replay_failed",note:"No private prompts or provider error bodies exported."}));}
}
