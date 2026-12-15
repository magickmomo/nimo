// One serial, isolated process per replay. No production bindings or write access.
import {DatabaseSync} from "node:sqlite";
import {setTimeout as delay} from "node:timers/promises";
import {parseArgs} from "node:util";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {importSnapshot} from "./snapshot-experiment.mjs";
import {sha256} from "./snapshot-envelope.mjs";
import {sqliteAdapter,loadWorldWorker} from "./isolated-world.mjs";
import {arms,prepare,decode,reviewer} from "./goal-auditor.mjs";
import {metrics,transition} from "./replay-metrics.mjs";

function settings(){
  const config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
  const section=config.split(/^\[vars\]\s*$/m)[1].split(/^\[/m)[0];
  const vars={};
  for(const line of section.split("\n")){
    if(!line.trim()||line.trim().startsWith("#"))continue;
    const match=line.match(/^([A-Z_0-9]+)\s*=\s*("[^"]*")\s*$/);
    if(!match)throw Error("Unsupported Worker variable syntax");
    vars[match[1]]=JSON.parse(match[2]);
  }
  if(vars.OPENAI_MODEL!=="gpt-6-luna"||vars.STABLE_TRAVEL_PILOT!=="true"||
    vars.API_BUDGET_ENABLED!=="true")throw Error("Review replay budget hooks before changing model or pilot");
  return vars;
}

// SQLite's built-in 'now' ignores JS Date. Route date functions (including
// defaults and triggers) through the same virtual UTC clock as the Worker.
function installClock(db){
  for(const name of ["strftime","datetime","date","time","unixepoch","julianday"]){
    const offset=name==="strftime"?1:0;
    const statements=new Map();
    db.function(name,{varargs:true},(...args)=>{
      if(args.length===offset||args[offset]==="now")args[offset]=new Date().toISOString();
      if(!statements.has(args.length)){
        const params=Array(args.length).fill("?").join(",");
        statements.set(args.length,nativeClock.prepare("SELECT "+name+"("+params+") AS value"));
      }
      const stmt=statements.get(args.length);
      return stmt.get(...args).value;
    });
  }
  db.function("current_timestamp",()=>new Date().toISOString().slice(0,19).replace("T"," "));
}
const nativeClock=new DatabaseSync(":memory:");

export function allowance(pence){
  if(typeof pence!=="number"||pence<=0||!Number.isSafeInteger(pence*10000))throw Error("Invalid cap");
  let used=0, held=0;
  return {
    reserve(value){
      if(held||!Number.isSafeInteger(value)||value<=0||used+value>pence*10000)return false;
      held=value;
      return true;
    },
    settle(value){
      if(!held||!Number.isSafeInteger(value)||value<0||value>held)throw Error("Invalid settlement");
      used+=value;held=0;
    },
    retain(){used+=held;held=0;},
    get total(){return used+held;}
  };
}

let busy=false;
export async function replay({sql,capturedAt,decisions=30,arm="control",respond,assess,privateTrace,paidCapPence,sharedBudget}){
  const start=Date.parse(capturedAt);
  if(busy||!Number.isFinite(start)||!capturedAt.endsWith("Z")||
    !Number.isInteger(decisions)||decisions<1||decisions>50||
    ![...arms,"recall-off"].includes(arm))throw Error("Invalid replay parameters");
  const paid=paidCapPence!==undefined;
  if(paid&&(respond||assess||!process.env.OPENAI_API_KEY))throw Error("Paid mode requires a key and no stub");
  const budget=paid?(sharedBudget??allowance(paidCapPence)):null;
  const previous=budget?.total??0;
  const errors={};
  function count(code){errors[code]=(errors[code]??0)+1;}
  const vars=settings();
  if(arm==="recall-off")vars.ACTION_OUTCOME_RECALL="off";
  const {tick,quote,lunaCharge}=await loadWorldWorker();
  const review=reviewer();
  let proposal,auditCalls=0,auditCost=0;
  if(busy)throw Error("Run replays serially");
  const db=importSnapshot(sql);
  const RealDate=Date, send=globalThis.fetch;
  const output={log:console.log,warn:console.warn,error:console.error};
  let ms=start,stop=null,request,step,outcome,reservation,charge;
  const requests=[],steps=[];
  const state=()=>JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
  const env={...vars,DB:sqliteAdapter(db),OPENAI_API_KEY:"offline",
    WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
  const url="https://api.openai.com/v1/responses";
  const headers={"Content-Type":"application/json",Authorization:"Bearer "+process.env.OPENAI_API_KEY};
  async function provider(init){
    for(let i=0;;i++){
      const res=await send(url,{...init,redirect:"error",headers,signal:AbortSignal.timeout(60000)});
      if(res.ok)return res;
      count("http_"+res.status);
      if(!sharedBudget||res.status!==429||i>=3)return res;
      await res.body?.cancel();
      await delay(2000*2**i);
    }
  }
  async function judge(payload){
    if(!paid)return assess?.(payload);
    const body=JSON.stringify(payload);
    if(!budget.reserve(quote(body,"cognition").reserve)){stop="cap";return;}
    auditCalls++;
    try{
      const res=await provider({method:"POST",body});
      if(!res.ok)throw Error("Reviewer unavailable");
      const {usage,output}=await res.json();
      if(![usage.input_tokens,usage.output_tokens].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error("Missing usage");
      const cost=lunaCharge(usage.input_tokens,usage.output_tokens,usage.input_tokens_details);
      budget.settle(cost);auditCost+=cost;
      const calls=output.filter(o=>o.type==="function_call");
      if(calls.length===1&&calls[0].name==="assess")return JSON.parse(calls[0].arguments);
    }catch{
      // Never interpret a service failure as progress, or reuse its reservation.
      budget.retain();count("review_failure");
      if(!sharedBudget||errors.review_failure>=4)stop="audit_error";
    }
  }
  busy=true;
  try{
    globalThis.Date=class extends RealDate{
      constructor(...args){super(...(args.length?args:[ms]));}
      static now(){return ms;}
    };
    installClock(db);
    console.error=console.warn=()=>{};
    console.log=(tag,raw)=>{
      if(tag==="NIMO_PILOT_STEP")step=JSON.parse(raw);
      if(tag==="NIMO_DECISION_OUTCOME")outcome=JSON.parse(raw);
      if(tag==="NIMO_PILOT_RESERVATION")reservation=JSON.parse(raw);
      if(tag==="NIMO_PILOT_CHARGE")charge=JSON.parse(raw);
    };
    globalThis.fetch=async(url,init)=>{
      if(requests.length>=decisions){
        stop="queue_interrupted";throw Error("Decision limit reached");
      }
      const payload=JSON.parse(init.body);
      if(String(url)!=="https://api.openai.com/v1/responses"||payload.model!==vars.OPENAI_MODEL||
        payload.tools?.[0]?.name!=="decide_turn"||request||!reservation){
        stop="unsupported_request";
        throw Error("Replay only supports autonomous decisions");
      }
      const context=JSON.parse(payload.input.slice(payload.input.indexOf("\n\n{")+2));
      const think=payload.tools[0].parameters.properties.now?.anyOf?.some(v=>v.properties.commitment);
      if(arms.slice(1).includes(arm)&&!context.goalCompletion){
        stop="review_unavailable";throw Error("Goal review pilot unavailable");
      }
      const mode=prepare(payload,context,arm,review.feedback);
      if(mode)init={...init,body:JSON.stringify(payload)};
      if(paid&&!budget.reserve(Math.max(reservation.reserve,quote(init.body,"cognition").reserve))){
        stop="cap";throw Error("Insufficient allowance");
      }
      request={seconds:(ms-start)/1000,hash:sha256(init.body),bytes:Buffer.byteLength(init.body),
        hasGoal:!!context.currentIntention,fullness:context.needsPercent.fullness,
        memories:context.recentMemories?.length??0,projects:context.projects?.length??0};
      requests.push(request);
      if(paid){
        const res=await provider(init);
        if(!mode||!res.ok)return res;
        const data=await res.json();
        const call=data.output?.find(o=>o.type==="function_call");
        if(call){
          try{
            const args=JSON.parse(call.arguments);
            proposal=decode(args,mode,think);
            call.arguments=JSON.stringify(args);
          }catch{call.arguments="{}";}
        }
        return Response.json(data);
      }
      // A transport probe only. Scripted decisions cannot establish behaviour.
      const args=respond?await respond(payload,requests.length):{
        now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},
        next:[],doneWhen:null,goalAssessment:null,
        newGoal:mode?.mayStart?{objective:"Test the replay",doneWhen:"A note is recorded."}:null};
      if(mode)proposal=decode(args,mode,think);
      return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}],
        usage:{input_tokens:0,output_tokens:0}});
    };
    const initial=state();
    let waits=0;
    while(!stop&&ms-start<86400000){
      const before=state();
      // Drain the final decision's queued actions without buying another turn.
      if(requests.length>=decisions&&!before.actionSequence)break;
      request=step=outcome=reservation=charge=proposal=null;
      const result=await tick(env);
      if(request&&paid){
        if(!charge||charge.id!==reservation.id||charge.status!=="settled"){
          budget.retain();count("unsettled");
          if(!sharedBudget||errors.unsettled>=2||charge?.status==="overrun"){stop="unsettled";break;}
        }else{
          budget.settle(charge.chargedMicropounds);
          Object.assign(request,{input:charge.input,cached:charge.cached,microGBP:charge.chargedMicropounds});
        }
      }
      if(request)request.status=result.status;
      if(stop)break;
      if(result.status==="sleeping"){stop="sleeping";break;}
      if(result.status==="budget_wait")waits++;
      if(step){
        const after=state();
        await review.observe({arm,db,before,after,step,index:requests.length,proposal,judge});
        if(arms.slice(1).includes(arm)){
          db.prepare("UPDATE world SET state=? WHERE id=1").run(JSON.stringify(after));
        }
        const event=step.action==="update_project"?after.intentionProgress?.attempts?.at(-1)?.eventId:null;
        const kind=event?db.prepare("SELECT action FROM events WHERE id=?").get(event)?.action:null;
        steps.push({seconds:(ms-start)/1000,action:step.action,queued:step.queued,
          inserted:step.insertedTravel,accepted:step.accepted,fullness:outcome?.fullness,
          instant:!!proposal&&!after.currentGoal&&after.intentionProgress?.lastTransition?.operation==="complete",change:transition(before,after),event:["PROJECT_NOTES_EDITED","PROJECT_UNCHANGED","PROJECT_UPDATED"].includes(kind)?kind:null});
      }
      // Never sleep. The copied scheduler advances in virtual time only.
      const due=Date.parse(db.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick);
      ms=Math.max(ms+(result.status==="action_in_progress"?2000:1000),
        result.status==="action_in_progress"?0:Math.min(due||0,ms+60000));
    }
    const stats=metrics(steps);
    // A goal born and closed on one step produces no state transition.
    // Queued actions can share a decision index, so count via the step flags.
    for(const s of steps)if(s.instant){stats.goals.started++;stats.goals.completed++;}
    privateTrace?.(review.history);
    const cycles=review.cycles;
    const verifiedCycles=cycles.filter(c=>!c.revision&&c.end!==null&&c.evidence.length).length;
    const finished=!stop&&requests.length===decisions;
    return {cycles,verifiedCycles,auditCalls,auditCost,verdicts:review.counts,mode:paid?"model":"scripted",arm,snapshot:sha256(sql),capturedAt,
      settings:sha256(JSON.stringify(vars)),model:vars.OPENAI_MODEL,requested:decisions,
      initialGoal:!!initial.currentGoal,initialQueue:!!initial.actionSequence,
      stop:stop??(finished?"complete":"time_limit"),waits,simulatedSeconds:(ms-start)/1000,
      decisions:requests.length,rejected:requests.filter(r=>r.status==="model_error").length,
      ...stats,errors,microGBP:budget?budget.total-previous:null,
      microGBPPerOutput:paid&&stats.outputs&&finished?(budget.total-previous)/stats.outputs:null,requests,steps};
  }finally{
    globalThis.Date=RealDate;globalThis.fetch=send;Object.assign(console,output);
    db.close();busy=false;
  }
}

// Pick one observable symptom before running the control. A failed match
// stops the comparison before spending anything on a candidate.
export async function compare(options,gate){
  const tests={
    "repeated-meals":r=>r.highFullnessMeals>=2,
    "project-loop":r=>r.unchangedProjects+r.noteEdits>=2,
    "no-research-or-code":r=>r.milestones.oracleQueued+r.milestones.codeSaved===0&&r.accepted>0,
  };
  if(!Object.hasOwn(tests,gate))throw Error("Unknown baseline check");
  const control=await replay({...options,arm:"control"});
  const matched=control.stop==="complete"&&tests[gate](control);
  if(!matched)return {gate,matched,control};
  const remaining=options.paidCapPence===undefined?undefined:
    Math.floor((options.paidCapPence*10000-control.microGBP)/10000);
  if(remaining===0)return {gate,matched,control,stop:"cap"};
  const candidate=await replay({...options,arm:"recall-off",paidCapPence:remaining});
  return {gate,matched,control,candidate,comparable:candidate.stop==="complete"&&
    control.decisions===candidate.decisions&&control.mode==="model"};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const {values}=parseArgs({options:{
      snapshot:{type:"string"},at:{type:"string"},decisions:{type:"string",default:"30"},
      "paid-cap-pence":{type:"string"},compare:{type:"string"},
    }});
    const opts={sql:readFileSync(values.snapshot,"utf8"),capturedAt:values.at,
      decisions:Number(values.decisions),paidCapPence:values["paid-cap-pence"]===undefined?
        undefined:Number(values["paid-cap-pence"])};
    const report=values.compare?await compare(opts,values.compare):await replay(opts);
    process.stdout.write(JSON.stringify(report,null,2)+"\n");
    if([report.control??report,report.candidate].some(r=>r&&r.stop!=="complete"))process.exitCode=2;
  }catch{
    // SQL errors and model responses can contain private snapshot text.
    console.error("Replay failed. Check trusted SQL snapshot, UTC capture time, decision limit and mode.");
    process.exitCode=1;
  }
}
