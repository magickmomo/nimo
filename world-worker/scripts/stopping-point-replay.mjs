// One serial, isolated process per replay. No production bindings or write access.
import {DatabaseSync} from "node:sqlite";
import {parseArgs} from "node:util";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {importSnapshot} from "./snapshot-experiment.mjs";
import {sha256} from "./snapshot-envelope.mjs";
import {sqliteAdapter,loadWorldWorker} from "./isolated-world.mjs";
import {metrics,transition} from "./replay-metrics.mjs";

function settings(config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8")){
  const section=config.split(/^\[vars\]\s*$/m)[1].split(/^\[/m)[0];
  const vars={};
  for(const line of section.split("\n")){
    if(!line.trim()||line.trim().startsWith("#"))continue;
    const match=line.match(/^([A-Z_0-9]+)\s*=\s*("[^"]*")\s*$/);
    if(!match)throw Error("Unsupported Worker variable syntax");
    vars[match[1]]=JSON.parse(match[2]);
  }
  if(vars.OPENAI_MODEL!=="gpt-6-luna"||vars.STABLE_TRAVEL_PILOT!=="false"||vars.WORLD_PROMPT_CACHE_PILOT!=="true"||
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
  if(!Number.isSafeInteger(pence)||pence<=0||!Number.isSafeInteger(pence*10000))throw Error("Invalid cap");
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
    get total(){return used+held;}
  };
}

let busy=false;
export async function replay({sql,capturedAt,decisions=30,arm="control",respond,paidCapPence,testConfig,prompt,beginAt="2026-12-16T06:00:05.000Z"}){
  const start=Date.parse(beginAt);
  if(sha256(prompt)!=="64708d30f643012ddce1d4389df36efb78fb37a2e653278c3f934d79821aaaa4")throw Error("Pinned prompt digest mismatch");
  if(busy||!Number.isFinite(start)||!capturedAt.endsWith("Z")||
    !Number.isInteger(decisions)||decisions<1||decisions>50||
    !["control","recall-off"].includes(arm))throw Error("Invalid replay parameters");
  const paid=paidCapPence!==undefined;
  if(paid&&(respond||!process.env.OPENAI_API_KEY))throw Error("Paid mode requires a key and no stub");
  const budget=paid?allowance(paidCapPence):null;
  // Tests can replay a historical config without changing the live CLI guard.
  const vars=settings(testConfig);
  if(arm==="recall-off")vars.ACTION_OUTCOME_RECALL="off";
  const {tick}=await loadWorldWorker();
  if(busy)throw Error("Run replays serially");
  const db=importSnapshot(sql);
  const RealDate=Date, send=globalThis.fetch;
  const output={log:console.log,warn:console.warn,error:console.error};
  let ms=start,stop=null,request,step,outcome,reservation,charge;
  const requests=[],steps=[];
  const state=()=>JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
  const pinned=db.prepare("SELECT state,(SELECT max(id) FROM events) AS lastEvent,(SELECT autonomous_enabled FROM world_control WHERE id=1) AS awake FROM world WHERE id=1").get();
  const original=JSON.parse(pinned.state);
  if(original.tickCount!==11195||original.lastTick!=="2026-12-15T21:56:07.613Z"||pinned.lastEvent!==18707||pinned.awake!==1)throw Error("Snapshot no longer matches the requested stopping point");
  const archiveKey="config/world-prompt-20261215-v2.txt";
  const env={...vars,DB:sqliteAdapter(db),OPENAI_API_KEY:"offline",
    ARCHIVES:{get:async(key)=>key===archiveKey?{size:prompt.length,arrayBuffer:async()=>Uint8Array.from(prompt).buffer}:null,put:async()=>{}},
    WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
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
      reservation=db.prepare("SELECT id,reserved AS reserve FROM api_budget_calls WHERE day=? AND purpose='cognition' AND status='reserved' ORDER BY rowid DESC LIMIT 1").get(new Date().toISOString().slice(0,10));
      if(String(url)!=="https://api.openai.com/v1/responses"||payload.model!==vars.OPENAI_MODEL||
        payload.tools?.[0]?.name!=="decide_turn"||request||!reservation){
        stop="unsupported_request";
        throw Error("Replay only supports autonomous decisions");
      }
      if(paid&&!budget.reserve(reservation.reserve)){
        stop="cap";throw Error("Insufficient allowance");
      }
      const cachedPrompt=payload.prompt_cache_options?.mode==="explicit";
      const context=JSON.parse(Array.isArray(payload.input)
        ? payload.input.findLast(message=>message.role==="user").content
        : payload.input.slice(payload.input.indexOf("\n\n{")+2));
      request={number:requests.length+1,seconds:(ms-start)/1000,hash:sha256(init.body),bytes:Buffer.byteLength(init.body),cachedPrompt,
        hasGoal:!!context.currentIntention,fullness:context.needsPercent.fullness,
        memories:context.recentMemories?.length??0,projects:context.projects?.length??0};
      requests.push(request);
      if(paid){
        return send(url,{...init,redirect:"error",headers:{...init.headers,
          Authorization:"Bearer "+process.env.OPENAI_API_KEY}});
      }
      // A transport probe only. Scripted decisions cannot establish behaviour.
      const args=respond?await respond(payload,requests.length):{
        now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},
        next:[],doneWhen:null,goalAssessment:null};
      return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}],
        usage:{input_tokens:0,output_tokens:0}});
    };
    const initial=state();
    let waits=0;
    const trail=[];
    while(!stop&&ms-start<86400000){
      const before=state();
      // Drain the final decision's queued actions without buying another turn.
      if(requests.length>=decisions&&!before.actionSequence)break;
      request=step=outcome=reservation=charge=null;
      const result=await tick(env);
      if(request&&paid){
        charge=db.prepare("SELECT id,status,charged AS chargedMicropounds,input_tokens AS input FROM api_budget_calls WHERE id=?").get(reservation.id);
        if(charge)charge.cached=outcome?.usage?.cached_input_tokens??0;
        if(!charge||charge.id!==reservation.id||charge.status!=="settled"){
          stop="unsettled";break;
        }
        budget.settle(charge.chargedMicropounds);
        Object.assign(request,{input:charge.input,cached:charge.cached,microGBP:charge.chargedMicropounds});
      }
      if(request)request.status=result.status;
      if(stop)break;
      if(result.status==="sleeping"){stop="sleeping";break;}
      if(result.status==="budget_wait")waits++;
      if(outcome){
        const evt=outcome.eventId?db.prepare("SELECT action FROM events WHERE id=?").get(outcome.eventId)?.action:null;
        const clean=(x)=>typeof x==="string"&&/^[A-Za-z_]{1,45}$/.test(x)?x:null;
        let action=clean(outcome.tool)??clean(outcome.action)?.toLowerCase()??"unknown";
        if(outcome.action==="OBSERVE"&&transition(before,state()))action="update_intention";
        const rec={decision:request?.number??requests.length,seconds:(ms-start)/1000,action,
          queued:!request,accepted:!outcome.failed,fullness:outcome.fullness,change:transition(before,state()),event:clean(evt)};
        steps.push(rec);trail.push(rec);
        if(request){request.chosen=action;request.effect=rec.event;request.beforeFullness=rec.fullness;}
      }
      if(step&&!outcome){
        const after=state();
        const event=step.action==="update_project"?after.intentionProgress?.attempts?.at(-1)?.eventId:null;
        const kind=event?db.prepare("SELECT action FROM events WHERE id=?").get(event)?.action:null;
        steps.push({seconds:(ms-start)/1000,action:step.action,queued:step.queued,
          inserted:step.insertedTravel,accepted:step.accepted,fullness:outcome?.fullness,
          change:transition(before,after),event:["PROJECT_NOTES_EDITED","PROJECT_UNCHANGED","PROJECT_UPDATED"].includes(kind)?kind:null});
      }
      // Never sleep. The copied scheduler advances in virtual time only.
      const due=Date.parse(db.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick);
      ms=Math.max(ms+(result.status==="action_in_progress"?2000:1000),
        result.status==="action_in_progress"?0:Math.min(due||0,ms+60000));
    }
    const stats=metrics(steps);
    const finished=!stop&&requests.length===decisions;
    return {mode:paid?"model":"scripted",arm,snapshot:sha256(sql),capturedAt,
      settings:sha256(JSON.stringify(vars)),model:vars.OPENAI_MODEL,requested:decisions,
      initialGoal:!!initial.currentGoal,initialQueue:!!initial.actionSequence,
      stop:stop??(finished?"complete":"time_limit"),waits,simulatedSeconds:(ms-start)/1000,
      decisions:requests.length,rejected:requests.filter(r=>r.status==="model_error").length,
      ...stats,startTick:original.tickCount,startEvent:pinned.lastEvent,beginAt,trail,microGBP:budget?.total??null,
      microGBPPerOutput:paid&&stats.outputs&&finished?budget.total/stats.outputs:null,requests,steps};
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
      prompt:{type:"string"},
      snapshot:{type:"string"},at:{type:"string"},decisions:{type:"string",default:"30"},
      "paid-cap-pence":{type:"string"},compare:{type:"string"},
    }});
    const opts={sql:readFileSync(values.snapshot,"utf8"),capturedAt:values.at,prompt:readFileSync(values.prompt),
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
