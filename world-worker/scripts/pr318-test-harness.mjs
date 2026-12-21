// One serial, isolated process per replay. No production bindings or write access.
import {DatabaseSync} from "node:sqlite";
import {parseArgs} from "node:util";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {importSnapshot} from "./snapshot-experiment.mjs";
import {sha256} from "./snapshot-envelope.mjs";
import {sqliteAdapter,loadWorldWorker} from "./isolated-world.mjs";
import {metrics,transition} from "./replay-metrics.mjs";
import {hourlyController} from "./hourly-pursuit.mjs";

function settings(config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8")){
  const section=config.split(/^\[vars\]\s*$/m)[1].split(/^\[/m)[0];
  const vars={};
  for(const line of section.split("\n")){
    if(!line.trim()||line.trim().startsWith("#"))continue;
    const match=line.match(/^([A-Z_0-9]+)\s*=\s*("[^"]*")\s*$/);
    if(!match)throw Error("Unsupported Worker variable syntax");
    vars[match[1]]=JSON.parse(match[2]);
  }
  const supported=vars.STABLE_TRAVEL_PILOT==="true"||(vars.LEAN_WORLD_PROMPT==="true"&&vars.WORLD_PROMPT_CACHE_PILOT==="true"&&vars.FAST_ACTION_QUEUE==="true");
  if(vars.OPENAI_MODEL!=="gpt-6-luna"||!supported||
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
    get total(){return used+held;},
    get settled(){return used;},
    get pending(){return held;}
  };
}

let busy=false;
export async function replay({sql,capturedAt,decisions=30,arm="control",respond,paidCapPence,testConfig,resumeAwake=false,resumeCopy=false,hourlyCadence=false,planRespond,nativeHourly=false,minutes,freshCopyAllowance=false}){
  const start=Date.parse(capturedAt);
  if(busy||!Number.isFinite(start)||!capturedAt.endsWith("Z")||
    !Number.isInteger(decisions)||decisions<1||decisions>(minutes===undefined?50:200)||
    (minutes!==undefined&&(!Number.isInteger(minutes)||minutes<60||minutes>75||!nativeHourly))||
    (freshCopyAllowance&&minutes===undefined)||
    !["control","recall-off","compact-spatial","compact-spatial-off","hourly-pursuit"].includes(arm))throw Error("Invalid replay parameters");
  const paid=paidCapPence!==undefined;
  if(paid&&(respond||planRespond||!process.env.OPENAI_API_KEY))throw Error("Paid mode requires a key and no stub");
  const budget=paid?allowance(paidCapPence):null;
  // Tests can replay a historical config without changing the live CLI guard.
  const vars=settings(testConfig);
  if(arm==="recall-off")vars.ACTION_OUTCOME_RECALL="off";
  if(arm==="compact-spatial")vars.COMPACT_SPATIAL_CONTEXT="true";
  if(arm==="compact-spatial-off")vars.COMPACT_SPATIAL_CONTEXT="false";
  const {tick,resumeJourney}=await loadWorldWorker();
  if(busy)throw Error("Run replays serially");
  const db=importSnapshot(sql);
  const RealDate=Date, send=globalThis.fetch;
  const output={log:console.log,warn:console.warn,error:console.error};
  let ms=start,stop=null,request,step,outcome,reservation,charge;
  const requests=[],steps=[],plans=[],plannerCalls=[],pursuitClosures=[],foodTimeline=[],plannerBudgetBlocks=[];
  let windowEnd=Infinity, initialScreen=null;
  const hourly=arm==="hourly-pursuit"?hourlyController({onPlan:p=>plans.push(p),onClose:p=>pursuitClosures.push(p),choose:async payload=>{
    if(!paid)return planRespond?planRespond(payload,plans.length+1):{candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],selected:{type:"interest",goal:"Inspect an object",why:"Learn about the garden",successCriteria:["An inspection succeeds"],firstStep:"Travel to an object",completionProof:null}};
    const body=JSON.stringify(payload);
    const call={seconds:(ms-start)/1000,bytes:Buffer.byteLength(body),reasoning:payload.reasoning.effort,maxOutput:payload.max_output_tokens};plannerCalls.push(call);
    const reserve=Math.ceil(((Buffer.byteLength(body)+4096)*0.25+payload.max_output_tokens*0.5)*1.25);
    if(!budget.reserve(reserve)){stop="cap";throw Error("Hourly cap");}
    const response=await send("https://api.openai.com/v1/responses",{method:"POST",redirect:"error",headers:{"Content-Type":"application/json",Authorization:"Bearer "+process.env.OPENAI_API_KEY},body,signal:AbortSignal.timeout(120000)});
    call.httpStatus=response.status;
    if(!response.ok){stop="planner_http_"+response.status;throw Error("Hourly provider failure");}
    const data=await response.json(), usage=data.usage;
    if(!usage||!Number.isSafeInteger(usage.input_tokens)||!Number.isSafeInteger(usage.output_tokens)){stop="planner_missing_usage";throw Error("Missing hourly usage");}
    call.input=usage.input_tokens;call.output=usage.output_tokens;call.reasoningTokens=usage.output_tokens_details?.reasoning_tokens??null;
    call.charge=Math.ceil((usage.input_tokens*0.25+usage.output_tokens*0.5)*1.25);budget.settle(call.charge);
    const message=data.output?.filter(o=>o.type==="message").flatMap(o=>o.content??[]).find(c=>c.type==="output_text");
    if(!message||data.status!=="completed"){stop=data.incomplete_details?.reason==="max_output_tokens"?"planner_output_limit":"planner_incomplete";throw Error("Incomplete hourly choice");}
    return JSON.parse(message.text);
  }}):undefined;
  const state=()=>JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
  const nativeCalls=[];
  const env={...vars,...(nativeHourly?{ARCHIVES:{put:async(key,value)=>{
    if(!key.startsWith("hourly-pursuit/"))return;
    const x=JSON.parse(value);
    if(key.endsWith("-closure.json"))pursuitClosures.push({status:x.status,receipts:x.evidenceIds?.length??0});
    else if(x.status==="selected")plans.push({type:x.selected?.type});
    else if(x.status==="budget_blocked")plannerBudgetBlocks.push({seconds:(ms-start)/1000});
  }}}:{}),DB:sqliteAdapter(db),OPENAI_API_KEY:"offline",REPLAY_TRACE:"true",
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
      // Fixed reason codes and schema-derived diagnostics only; no raw model arguments.
      if(tag==="NIMO_PILOT_REJECTION"&&request){
        const {reasonCode,rejectionStage,problem,attemptedAction,field,offeredValueCount,missingFields,unexpectedFieldCount}=JSON.parse(raw);
        request.rejection={reasonCode,rejectionStage,problem,attemptedAction,field,offeredValueCount,missingFields,unexpectedFieldCount};
      }
      if(tag==="NIMO_PILOT_RESERVATION")reservation=JSON.parse(raw);
      if(tag==="NIMO_PILOT_CHARGE")charge=JSON.parse(raw);
    };
    globalThis.fetch=async(url,init)=>{
      const payload=JSON.parse(init.body);
      const isPlanner=nativeHourly&&payload.text?.format?.name==="hourly_pursuit"&&!payload.tools?.length;
      if(!isPlanner&&requests.length>=decisions){
        stop="queue_interrupted";throw Error("Decision limit reached");
      }
      if(String(url)!=="https://api.openai.com/v1/responses"||payload.model!==vars.OPENAI_MODEL||
        (!isPlanner&&payload.tools?.[0]?.name!=="decide_turn")||request||!reservation){
        stop="unsupported_request";
        throw Error("Replay only supports autonomous decisions");
      }
      if(paid&&!budget.reserve(reservation.reserve)){
        stop="cap";throw Error("Insufficient allowance");
      }
      const context=JSON.parse(Array.isArray(payload.input)
        ? payload.input.findLast(message=>message.role==="user").content
        : payload.input.slice(payload.input.indexOf("\n\n{")+2));
      request={seconds:(ms-start)/1000,hash:sha256(init.body),bytes:Buffer.byteLength(init.body),planner:isPlanner,reservedMicroGBP:reservation.reserve,outcomeFacts:context.observedActionHistory?.length??0,
        fruitEvidence:(context.observedActionHistory??[]).filter(x=>typeof x==='string'&&/\b(amber|red|blue) fruit\b/i.test(x)).length,
        hasGoal:!!context.currentIntention,fullness:context.needsPercent?.fullness??context.fullness??null,
        memories:context.recentMemories?.length??0,projects:context.projects?.length??0};
      if(isPlanner)nativeCalls.push(request);else requests.push(request);
      if(paid){
        return send(url,{...init,redirect:"error",headers:{...init.headers,
          Authorization:"Bearer "+process.env.OPENAI_API_KEY}});
      }
      if(isPlanner)return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],selected:{type:"interest",goal:"Inspect an object",why:"Learn about the garden",successCriteria:["An inspection succeeds"],firstStep:"Travel to an object",completionProof:null}})}]}],usage:{input_tokens:0,output_tokens:0}});
      // A transport probe only. Scripted decisions cannot establish behaviour.
      const args=respond?await respond(payload,requests.length):{
        now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},
        next:[],doneWhen:null,goalAssessment:null};
      return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}],
        usage:{input_tokens:0,output_tokens:0}});
    };
    const initial=state();
    const initiallyEnabled=db.prepare("SELECT autonomous_enabled FROM world_control WHERE id=1").get().autonomous_enabled===1;
    const initialJourney=db.prepare("SELECT status FROM world_journey WHERE id=1").get().status;
    // Resume only this isolated SQLite copy when explicitly requested.
    if(resumeCopy&&!initiallyEnabled)db.prepare("UPDATE world_control SET autonomous_enabled=1 WHERE id=1").run();
    // Start the isolated measurement when the existing plan is due to renew.
    // Do not delete persisted state or change the live planner's cooldown.
    const renewal=initial.hourlyPlanning?.expiresAt;
    if(nativeHourly&&Number.isSafeInteger(renewal)&&renewal>ms){
      if(renewal-ms>3600000)throw Error("Unexpected hourly plan boundary");
      ms=renewal+1000;
    }
    // Advance virtual time to the next scheduled wake if the copy is asleep.
    const ukHour=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",hour:"2-digit",hourCycle:"h23"});
    if(resumeAwake){
      while(Number(ukHour.format(new Date(ms)))>=22||Number(ukHour.format(new Date(ms)))<6)ms=Math.floor(ms/60000)*60000+60000;
    }
    if(freshCopyAllowance&&!initial.budgetPause){
      const due=Date.parse(db.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick);
      if(Number.isFinite(due)&&due>ms&&due-ms<=3600000)ms=due;
    }
    const resumedAt=new Date(ms).toISOString();
    if(freshCopyAllowance){
      // Experimental A/B starts with its own identical spend history.
      // This is an in-memory SQLite clone, never production. Keep safety stops,
      // prior days, monthly limits, the normal pacing formula, and both caps.
      const day=resumedAt.slice(0,10);
      db.prepare("DELETE FROM api_budget_calls WHERE day=? AND purpose='cognition'").run(day);
      // Remove the copied retry deadline only if it belonged to the budget pause
      // that this isolated allowance replaces. Preserve ordinary cooldowns.
      db.prepare("UPDATE world SET next_tick=CASE WHEN json_type(state,'$.budgetPause')='object' AND next_tick>? THEN ? ELSE next_tick END, state=json_remove(state,'$.budgetPause') WHERE id=1").run(resumedAt,resumedAt);
    }
    if(minutes!==undefined){
      windowEnd=ms+minutes*60000;
      const facts=db.prepare("SELECT COUNT(*) AS n FROM action_outcomes WHERE CASE WHEN json_valid(lookup_key) THEN json_extract(lookup_key,'$[0]') END IN ('eat_fruit','eat_item')").get().n;
      const fresh=db.prepare("SELECT action,COUNT(*) AS n FROM events WHERE julianday(created_at)>=julianday(?) AND action IN ('SKETCH_FINISHED','GALLERY_ARTWORK_HUNG','TERMINAL_DRAFT_SAVED','HARVEST_CROP_OK','SELL_ITEM_OK') GROUP BY action").all(new RealDate(start-7200000).toISOString());
      const amberKnown=db.prepare("SELECT COUNT(*) AS n FROM world_food_trees WHERE fruit='amber' AND last_seen_stock>0").get().n;
      const amberHeld=db.prepare("SELECT COUNT(*) AS n FROM world_food_inventory WHERE fruit='amber'").get().n;
      initialScreen={amberKnown,amberHeld,copyHadBudgetPause:!!initial.budgetPause,nextTickAfterResume:db.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick,storedFullness:Math.round(100*(1-initial.emotions.hunger)),mealFacts:facts,milestones:fresh,goalActive:!!initial.currentGoal,queued:!!initial.actionSequence};
      if(paid&&(initialScreen.storedFullness>35||facts<2||amberKnown+amberHeld===0))throw Error("Hunger snapshot not eligible");
    }
    if((resumeAwake||resumeCopy)&&(initiallyEnabled||resumeCopy))await resumeJourney(env.DB,new Date(ms));
    let waits=0,latestEaten=minutes===undefined?0:db.prepare("SELECT COALESCE(MAX(id),0) AS n FROM events").get().n;
    const sinceRenewal=()=>Math.floor((ms-Date.parse(resumedAt))/1000);
    while(!stop&&ms-start<86400000&&ms<windowEnd){
      const before=state();
      // Drain the final decision's queued actions without buying another turn.
      if(requests.length>=decisions&&!before.actionSequence)break;
      request=step=outcome=reservation=charge=null;
      let result;
      try{result=await tick(env,false,hourly);}catch(error){if(hourly){stop=stop??(String(error).includes("Hourly context exceeds maximum")?"planner_context_overflow":String(error).includes("Invalid hourly pursuit")?"invalid_hourly_pursuit":"planner_or_tick_error");break;}throw error;}
      if(request&&paid){
        if(!charge||charge.id!==reservation.id||charge.status!=="settled"){
          stop="unsettled";break;
        }
        budget.settle(charge.chargedMicropounds);
        Object.assign(request,{input:charge.input,cached:charge.cached,microGBP:charge.chargedMicropounds});
      }
      if(request)request.status=result.status;
      if(minutes!==undefined){
        const meals=db.prepare("SELECT id,content FROM events WHERE id>? AND action='EAT_OK' ORDER BY id").all(latestEaten);
        for(const meal of meals){
          latestEaten=meal.id;
          const match=meal.content.match(/^Ate ([a-z][a-z0-9 _-]{0,48})[.] Fullness ([0-9.]+)% → ([0-9.]+)%/i);
          const fruit=match?.[1]?.toLowerCase();
          foodTimeline.push({seconds:sinceRenewal(),subject:['amber fruit','red fruit','blue fruit'].includes(fruit)?fruit:'other',before:match?Number(match[2]):null,after:match?Number(match[3]):null});
        }
      }
      if(stop)break;
      if(result.status==="sleeping"){stop="sleeping";break;}
      if(result.status==="budget_wait")waits++;
      if(step){
        const after=state();
        const event=step.action==="update_project"?after.intentionProgress?.attempts?.at(-1)?.eventId:null;
        const kind=event?db.prepare("SELECT action FROM events WHERE id=?").get(event)?.action:null;
        steps.push({seconds:(ms-start)/1000,action:step.action,queued:step.queued,
          inserted:step.insertedTravel,accepted:step.accepted,fullness:outcome?.fullness,
          change:transition(before,after),event:["PROJECT_NOTES_EDITED","PROJECT_UNCHANGED","PROJECT_UPDATED"].includes(kind)?kind:null});
      }
      // Never sleep. The copied scheduler advances in virtual time only.
      const due=Date.parse(db.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick);
      ms=Math.max(ms+(hourlyCadence&&request?120000:result.status==="action_in_progress"?2000:1000),
        result.status==="action_in_progress"?0:Math.min(due||0,ms+60000));
    }
    const stats=metrics(steps);
    const finished=!stop&&(minutes===undefined?requests.length===decisions:ms>=windowEnd);
    return {mode:paid?"model":"scripted",arm,snapshot:sha256(sql),capturedAt,
      settings:sha256(JSON.stringify(vars)),model:vars.OPENAI_MODEL,requested:decisions,
      initialGoal:!!initial.currentGoal,initialQueue:!!initial.actionSequence,resumedAt,initiallyEnabled,initialJourney,resumedManualCopy:resumeCopy&&!initiallyEnabled,
      stop:stop??(finished?"complete":minutes!==undefined&&requests.length>=decisions?"decision_limit":"time_limit"),waits,initialScreen,windowMinutes:minutes??null,simulatedSeconds:(ms-start)/1000,
      decisions:requests.length,rejected:requests.filter(r=>r.status==="model_error").length,
      ...stats,plans,plannerCalls:nativeHourly?nativeCalls:plannerCalls,pursuitClosures,microGBP:budget?.total??null,
      settledMicroGBP:budget?.settled??null,heldMicroGBP:budget?.pending??null,foodTimeline,plannerBudgetBlocks,freshCopyAllowance,
      elapsedWindowSeconds:sinceRenewal(),endFullness:Math.round(100*(1-state().emotions.hunger)),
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
    "compact-spatial":r=>r.decisions>0,
    "project-loop":r=>r.unchangedProjects+r.noteEdits>=2,
    "no-research-or-code":r=>r.milestones.oracleQueued+r.milestones.codeSaved===0&&r.accepted>0,
  };
  if(!Object.hasOwn(tests,gate))throw Error("Unknown baseline check");
  const control=await replay({...options,arm:gate==="compact-spatial"?"compact-spatial-off":"control"});
  const matched=control.stop==="complete"&&tests[gate](control);
  if(!matched)return {gate,matched,control};
  const remaining=options.paidCapPence===undefined?undefined:
    Math.floor((options.paidCapPence*10000-control.microGBP)/10000);
  if(remaining===0)return {gate,matched,control,stop:"cap"};
  const candidate=await replay({...options,arm:gate==="compact-spatial"?"compact-spatial":"recall-off",paidCapPence:remaining});
  return {gate,matched,control,candidate,comparable:candidate.stop==="complete"&&
    control.decisions===candidate.decisions&&control.mode==="model"};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const {values}=parseArgs({options:{
      snapshot:{type:"string"},at:{type:"string"},decisions:{type:"string",default:"30"},
      "minutes":{type:"string"},"fresh-copy-allowance":{type:"boolean"},"paid-cap-pence":{type:"string"},"native-hourly":{type:"boolean"},"hourly-compare":{type:"boolean"},"hourly-only":{type:"boolean"},compare:{type:"string"},"resume-awake":{type:"boolean"},"resume-copy":{type:"boolean"},
    }});
    const opts={sql:readFileSync(values.snapshot,"utf8"),capturedAt:values.at,
      decisions:Number(values.decisions),minutes:values.minutes===undefined?undefined:Number(values.minutes),freshCopyAllowance:values["fresh-copy-allowance"],nativeHourly:values["native-hourly"],resumeAwake:values["resume-awake"],resumeCopy:values["resume-copy"],paidCapPence:values["paid-cap-pence"]===undefined?
        undefined:Number(values["paid-cap-pence"])};
    let report;
    if(values["hourly-compare"]){
      const cap=opts.paidCapPence;
      const controlCap=cap===undefined?undefined:Math.floor(cap/2);
      if(cap!==undefined&&controlCap<1)throw Error("Comparison cap too small");
      const control=await replay({...opts,hourlyCadence:true,paidCapPence:controlCap});
      const candidate=await replay({...opts,hourlyCadence:true,arm:"hourly-pursuit",paidCapPence:cap===undefined?undefined:cap-controlCap});
      report={control,candidate,capPence:cap??null,comparable:control.stop==="complete"&&candidate.stop==="complete"&&control.snapshot===candidate.snapshot&&control.decisions===candidate.decisions};
    } else if(values["hourly-only"])report=await replay({...opts,hourlyCadence:true,arm:"hourly-pursuit"});
    else report=values.compare?await compare(opts,values.compare):await replay(opts);
    process.stdout.write(JSON.stringify(report,null,2)+"\n");
    if([report.control??report,report.candidate].some(r=>r&&r.stop!=="complete"))process.exitCode=2;
  }catch{
    // SQL errors and model responses can contain private snapshot text.
    console.error("Replay failed. Check trusted SQL snapshot, UTC capture time, decision limit and mode.");
    process.exitCode=1;
  }
}
