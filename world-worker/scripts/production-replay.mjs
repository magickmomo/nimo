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

const drawingArms=["drawing-baseline","drawing-guidance","drawing-spatial","drawing-visual"];
const programArms=["drawing-program-control","drawing-program"];
let busy=false;
export async function replay({sql,capturedAt,decisions=30,arm="control",respond,paidCapPence,testConfig,resumeAwake=false,resumeCopy=false,hourlyCadence=false,planRespond,artworkSink,cognitiveTrial,engineeringTrial}){
  const start=Date.parse(capturedAt);
  if(busy||!Number.isFinite(start)||!capturedAt.endsWith("Z")||
    !Number.isInteger(decisions)||decisions<1||decisions>(engineeringTrial?90:cognitiveTrial?72:50)||
    !["control","recall-off","compact-spatial","compact-spatial-off","hourly-pursuit","world-editing-control","world-editing","generic-actions","generic-actor",...drawingArms,...programArms].includes(arm))throw Error("Invalid replay parameters");
  if(cognitiveTrial&&(
    arm!=="hourly-pursuit"||!hourlyCadence||typeof cognitiveTrial.auxiliary!=="function"||
    !["gpt-6-luna","meta/muse-ember-1.1"].includes(cognitiveTrial.plannerModel)||
    !["gpt-6-luna","meta/muse-ember-1.1"].includes(cognitiveTrial.memoryModel)))throw Error("Invalid cognitive trial");
  if(engineeringTrial&&(cognitiveTrial||arm!=="control"||!hourlyCadence||!resumeAwake||!resumeCopy||typeof engineeringTrial.planner!=="function"))throw Error("Invalid engineering trial");
  const paid=paidCapPence!==undefined;
  if(engineeringTrial&&paid&&paidCapPence>50)throw Error("Engineering arm cap exceeds 50p");
  if(paid&&(respond||planRespond||!process.env.OPENAI_API_KEY))throw Error("Paid mode requires a key and no stub");
  const budget=paid?allowance(paidCapPence):null;
  // Tests can replay a historical config without changing the live CLI guard.
  const vars=settings(testConfig);
  if(engineeringTrial){
    if(vars.HOURLY_PLANNER_MODEL!=="meta/muse-ember-1.1"||vars.HOURLY_PURSUIT_ENABLED!=="true")throw Error("Production planner settings changed");
    vars.EXACT_ACTION_SCHEMA=vars.ADAPTIVE_PURSUIT_CONTEXT=engineeringTrial.candidate?"true":"false";
  }
  if(arm==="recall-off")vars.ACTION_OUTCOME_RECALL="off";
  if(arm==="compact-spatial")vars.COMPACT_SPATIAL_CONTEXT="true";
  if(arm==="compact-spatial-off")vars.COMPACT_SPATIAL_CONTEXT="false";
  const programReplay=programArms.includes(arm);
  const drawingReplay=drawingArms.includes(arm)||programReplay;
  if(drawingArms.includes(arm))vars.DRAWING_FEEDBACK=arm.slice("drawing-".length);
  if(programReplay)vars.DRAWING_PROGRAM_ENABLED=arm==="drawing-program"?"true":"false";
  const editingReplay=arm==="world-editing"||arm==="world-editing-control";
  if(editingReplay)vars.WORLD_EDITING_ENABLED=arm==="world-editing"?"true":"false";
  const actorOnly=arm==="generic-actor";
  const genericReplay=actorOnly||arm==="generic-actions";
  if(genericReplay){
    if(vars.WORLD_PROMPT_CACHE_PILOT!=="true"||vars.LEAN_WORLD_PROMPT!=="true")
      throw Error("Generic replay requires the fixed lean actor prompt");
  }
  const {tick,resumeJourney,consolidatePersonalExperiences}=await loadWorldWorker();
  if(busy)throw Error("Run replays serially");
  const db=importSnapshot(sql);
  if(editingReplay){
    // Upgrade only the private replay copies, from the same capture.
    const inventorySql=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='garden_inventory'").get().sql;
    if(!inventorySql.includes("'trowel'"))db.exec(readFileSync(new URL("../migrations/103_garden_trowel.sql",import.meta.url),"utf8"));
  }
  const initialArtIds=drawingReplay?new Set(db.prepare("SELECT id FROM nimo_sketches").all().map(r=>r.id)):null;
  const drawingActions=[];
  const initialDrawing=drawingReplay?db.prepare("SELECT id,stroke_count FROM nimo_sketches WHERE status='drawing'").get():null;
  if(drawingReplay&&!initialDrawing){db.close();throw Error("Drawing comparison requires one active saved sketch");}
  const initialPatchCount=editingReplay?db.prepare("SELECT count(*) n FROM wildflower_patches").get().n:null;
  const editReceipts=[],visits=new Map(),latestEdits=new Map();
  function observeEdits(before,step){
    if(!editingReplay)return;
    const pos=db.prepare("SELECT x+1 x,y+1 y FROM world_position WHERE id=1").get();
    const near=point=>Math.abs(pos.x-point.x)+Math.abs(pos.y-point.y)<=1;
    for(const [id,visit] of visits){
      if(!near(visit.point))visit.left=true;
      else if(visit.left)visit.revisited=true;
    }
    if(!step?.accepted||step.action!=="edit_wildflower_patch")return;
    const row=db.prepare("SELECT action,detail FROM garden_transactions WHERE source_key=?").get("decision:"+(before.tickCount+1));
    if(!row||!["move_wildflower_patch","clear_wildflower_patch"].includes(row.action))return;
    const receipt=JSON.parse(row.detail);
    const previous=latestEdits.get(receipt.patchId);
    const reversal=!!(receipt.to&&previous?.to&&receipt.to.x===previous.from.x&&receipt.to.y===previous.from.y);
    editReceipts.push({operation:row.action,repeat:!!previous,reversal});
    latestEdits.set(receipt.patchId,receipt);
    visits.set(receipt.patchId,{point:receipt.to??receipt.from,left:false,revisited:false});
  }
  function editSummary(){
    if(!editingReplay)return {};
    const final=db.prepare("SELECT id,x+1 x,y+1 y FROM wildflower_patches").all();
    const persisted=[...latestEdits.values()].filter(r=>{
      const current=final.find(p=>p.id===r.patchId);
      return r.to?current?.x===r.to.x&&current?.y===r.to.y:!current;
    }).length;
    return {worldEditing:{enabled:arm==="world-editing",initialPatchCount,finalPatchCount:final.length,
      trowelOwned:!!db.prepare("SELECT 1 FROM garden_inventory WHERE kind='trowel'").get(),
      moves:editReceipts.filter(r=>r.operation==="move_wildflower_patch").length,
      clears:editReceipts.filter(r=>r.operation==="clear_wildflower_patch").length,
      repeatEdits:editReceipts.filter(r=>r.repeat).length,reversals:editReceipts.filter(r=>r.reversal).length,
      revisitedEdits:[...visits.values()].filter(v=>v.revisited).length,distinctEditedPatches:latestEdits.size,
      persistedEdits:persisted}};
  }
  const RealDate=Date, send=globalThis.fetch;
  const output={log:console.log,warn:console.warn,error:console.error};
  let ms=start,stop=null,request,step,outcome,reservation,charge;
  const requests=[],steps=[],plans=[],plannerCalls=[],pursuitClosures=[];
  const memoryCalls=[],learnedIds=new Set(),recalledIds=new Set();
  let reviewingMemory=false,memoryBatches=0,memoryProposals=0,memoryRejected=0,memoryScanned=0,recallTurns=0,recallAccepted=0;
  const startEvent=cognitiveTrial?db.prepare("SELECT coalesce(max(id),0) n FROM events").get().n:0;
  const finishedArtifacts=()=>({sketches:db.prepare("SELECT count(*) n FROM nimo_sketches WHERE status='finished'").get().n,projects:db.prepare("SELECT count(*) n FROM nimo_projects WHERE status='completed'").get().n});
  const initialFinished=cognitiveTrial?finishedArtifacts():null;
  const initialMemoryCount=cognitiveTrial?db.prepare("SELECT count(*) n FROM consolidated_memories_v2 WHERE category!='knowledge' AND status IN ('tentative','established')").get().n:0;
  async function auxiliary(payload,kind,model,records){
    const call={seconds:(ms-start)/1000,model,kind};
    records.push(call);
    try{
      const result=await cognitiveTrial.auxiliary(payload,kind,model,budget);
      Object.assign(call,result.metrics,{status:"completed"});
      return result.data;
    }catch(error){
      call.status=error?.code==="cap"?"cap":"provider_or_usage_error";
      if(Number.isInteger(error?.httpStatus))call.httpStatus=error.httpStatus;
      stop=call.status==="cap"?"cap":kind+"_provider_error";
      throw error;
    }
  }
  const hourly=arm==="hourly-pursuit"||editingReplay||genericReplay&&!actorOnly?hourlyController({onPlan:p=>plans.push(p),onClose:p=>pursuitClosures.push(p),choose:async payload=>{
    if(cognitiveTrial){
      const data=await auxiliary(payload,"planning",cognitiveTrial.plannerModel,plannerCalls);
      const message=data.output?.filter(o=>o.type==="message").flatMap(o=>o.content??[]).find(c=>c.type==="output_text");
      if(!message||data.status!=="completed"){stop="planner_incomplete";throw Error("Incomplete hourly choice");}
      const parsed=JSON.parse(message.text);
      plannerCalls.at(-1).hasProof=!!parsed.selected?.completionProof;
      return parsed;
    }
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
  const env={...vars,DB:sqliteAdapter(db),OPENAI_API_KEY:"offline",REPLAY_TRACE:"true",
    WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
  if(engineeringTrial){
    // Use the actual persisted live hourly planner. Only the provider and archive are replaced.
    env.ARCHIVES={put:async(_key,body)=>{const a=JSON.parse(body);
      if(a.format==="nimo-hourly-closure-v1")pursuitClosures.push({at:a.at,status:a.status,receiptCount:a.evidenceIds?.length??0});
      if(a.format==="nimo-hourly-plan-v1"&&a.status!=="attempted")plans.push({at:a.at,status:a.status,hasProof:!!a.selected?.completionProof});
    }};
    env.AI={run:async(model,payload)=>{
      if(model!==vars.HOURLY_PLANNER_MODEL||payload.reasoning?.effort!=="high"||payload.max_output_tokens!==6000||payload.text?.format?.name!=="hourly_pursuit"||!reservation||request)throw Error("Unexpected live planner request");
      if(paid&&!budget.reserve(reservation.reserve)){stop="cap";throw Error("Insufficient allowance");}
      const call={seconds:(ms-start)/1000,model,bytes:Buffer.byteLength(JSON.stringify(payload)),maxOutput:payload.max_output_tokens};
      plannerCalls.push(call);
      try{return await engineeringTrial.planner({model,...payload});}
      catch(error){stop="planner_provider_error";throw error;}
    }};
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
      // Fixed reason codes and schema-derived diagnostics only; no raw model arguments.
      if(tag==="NIMO_PILOT_REJECTION"&&request){
        const {reasonCode,rejectionStage,problem,attemptedAction,field,offeredValueCount,missingFields,unexpectedFieldCount}=JSON.parse(raw);
        request.rejection={reasonCode,rejectionStage,problem,attemptedAction,field,offeredValueCount,missingFields,unexpectedFieldCount};
      }
      if(tag==="NIMO_PILOT_RESERVATION")reservation=JSON.parse(raw);
      if(tag==="NIMO_PILOT_CHARGE")charge=JSON.parse(raw);
    };
    globalThis.fetch=async(url,init)=>{
      if(reviewingMemory){
        const payload=JSON.parse(init.body);
        if(String(url)!=="https://api.openai.com/v1/chat/completions"||payload.model!=="gpt-6-luna"||
           payload.reasoning_effort!=="high"||payload.response_format?.json_schema?.name!=="nimo_personal_memory_review")throw Error("Unexpected memory request");
        const data=await auxiliary(payload,"memory",cognitiveTrial.memoryModel,memoryCalls);
        if(data.choices?.[0]?.finish_reason!=="stop"){stop="memory_output_incomplete";throw Error("Incomplete memory review");}
        return Response.json(data);
      }
      if(requests.length>=decisions){
        stop="queue_interrupted";throw Error("Decision limit reached");
      }
      const payload=JSON.parse(init.body);
      if(String(url)!=="https://api.openai.com/v1/responses"||payload.model!==vars.OPENAI_MODEL||
        !(engineeringTrial?["decide_turn","resolve_action","choose_website_step"].includes(payload.tools?.[0]?.name):payload.tools?.[0]?.name==="decide_turn")||request||!reservation){
        stop="unsupported_request";
        throw Error("Replay only supports autonomous decisions");
      }
      if(paid&&!budget.reserve(reservation.reserve)){
        stop="cap";throw Error("Insufficient allowance");
      }
      const userContent=Array.isArray(payload.input)?payload.input.findLast(message=>message.role==="user").content:null;
      const specialized=engineeringTrial&&payload.tools?.[0]?.name!=="decide_turn";
      const context=specialized&&userContent===null?JSON.parse(payload.input.slice(payload.input.indexOf("\n{")+1)):JSON.parse(userContent===null?payload.input.slice(payload.input.indexOf("\n\n{")+2):
        Array.isArray(userContent)?userContent.find(c=>c.type==="input_text").text:userContent);
      request={seconds:(ms-start)/1000,hash:sha256(init.body),bytes:Buffer.byteLength(init.body),
        hasGoal:!!(context.currentIntention??context.goal),fullness:context.needsPercent?.fullness??null,
        ...(engineeringTrial?{tool:payload.tools[0].name,effort:payload.reasoning?.effort,maxOutput:payload.max_output_tokens,hasAdaptiveCondition:!!context.hourlyPursuit?.nextMilestone?.condition}:{}),
        memories:context.recentMemories?.length??0,projects:context.projects?.length??0};
      if(drawingReplay){
        request.imageCount=Array.isArray(userContent)?userContent.filter(c=>c.type==="input_image").length:0;
        request.textBytes=Buffer.byteLength(JSON.stringify(payload,(_k,v)=>v?.type==="input_image"?{type:v.type,detail:v.detail}:v));
      }
      if(genericReplay){
        if(!Array.isArray(payload.input)||!payload.prompt_cache_options)
          throw Error("Expected the cached actor prompt");
        // Hash, not export, the tools and developer prefix. Cache usage below
        // comes from the provider, not from our hash comparison.
        request.prefixHash=sha256(JSON.stringify({tools:payload.tools,input:payload.input[0]}));
      }
      if(cognitiveTrial){
        const recalled=(context.recentMemories??[]).map(m=>m.id).filter(id=>learnedIds.has(id));
        request.trialMemoriesRecalled=new Set(recalled).size;
        if(recalled.length){recallTurns++;for(const id of recalled)recalledIds.add(id);}
      }
      requests.push(request);
      if(paid){
        const response=await send(url,{...init,redirect:"error",headers:{...init.headers,
          Authorization:"Bearer "+process.env.OPENAI_API_KEY}});
        if(genericReplay&&response.ok){
          const data=await response.clone().json().catch(()=>null);
          const details=data?.usage?.input_tokens_details;
          request.cacheWrites=Number.isSafeInteger(details?.cache_write_tokens)?details.cache_write_tokens:null;
        }
        return response;
      }
      // A transport probe only. Scripted decisions cannot establish behaviour.
      const args=specialized?(payload.tools[0].name==="resolve_action"?{choice:"cancel"}:{choice:"exit",file:null,content:null,offset:null,date:null,files:null}):respond?await respond(payload,requests.length):{
        now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},
        next:[],doneWhen:null,goalAssessment:null};
      return Response.json({output:[{type:"function_call",name:payload.tools[0].name,arguments:JSON.stringify(args)}],
        usage:{input_tokens:0,output_tokens:0}});
    };
    const initial=state();
    const initiallyEnabled=db.prepare("SELECT autonomous_enabled FROM world_control WHERE id=1").get().autonomous_enabled===1;
    const initialJourney=db.prepare("SELECT status FROM world_journey WHERE id=1").get().status;
    // Resume only this isolated SQLite copy when explicitly requested.
    if(resumeCopy&&!initiallyEnabled)db.prepare("UPDATE world_control SET autonomous_enabled=1 WHERE id=1").run();
    // Advance virtual time to the next scheduled wake.
    const ukHour=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",hour:"2-digit",hourCycle:"h23"});
    if(resumeAwake){
      while(Number(ukHour.format(new Date(ms)))>=(engineeringTrial?19:22)||Number(ukHour.format(new Date(ms)))<6)ms=Math.floor(ms/60000)*60000+60000;
    }
    const resumedAt=new Date(ms).toISOString();
    if((resumeAwake||resumeCopy)&&(initiallyEnabled||resumeCopy))await resumeJourney(env.DB,new Date(ms));
    let waits=0;
    const deadline=engineeringTrial?ms+(engineeringTrial.seconds??10800)*1000:start+86400000;
    while(!stop&&ms<deadline){
      const plannerCount=plannerCalls.length;
      const before=state();
      // Drain the final decision's queued actions without buying another turn.
      if(requests.length>=decisions&&!before.actionSequence)break;
      request=step=outcome=reservation=charge=null;
      let result;
      try{result=await tick(env,false,hourly);}catch(error){if(hourly||engineeringTrial){stop=stop??(String(error).includes("Hourly context exceeds maximum")?"planner_context_overflow":String(error).includes("Invalid hourly pursuit")?"invalid_hourly_pursuit":"planner_or_tick_error");break;}throw error;}
      if(engineeringTrial&&plannerCalls.length>plannerCount){
        const call=plannerCalls.at(-1);
        if(paid){
          if(!charge||charge.id!==reservation.id||charge.status!=="settled"){stop=stop??"planner_unsettled";break;}
          budget.settle(charge.chargedMicropounds);
          Object.assign(call,{input:charge.input,output:charge.output,microGBP:charge.chargedMicropounds});
        }
        call.status=plans.at(-1)?.status??"unknown";
      }
      if(request&&paid){
        if(!charge||charge.id!==reservation.id||charge.status!=="settled"){
          stop="unsettled";break;
        }
        budget.settle(charge.chargedMicropounds);
        Object.assign(request,{input:charge.input,cached:charge.cached,microGBP:charge.chargedMicropounds,...((genericReplay||drawingReplay||engineeringTrial)?{output:charge.output}:{})});
      }
      if(request)request.status=result.status;
      if(cognitiveTrial&&request?.trialMemoriesRecalled&&step?.accepted)recallAccepted++;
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
      if(drawingReplay&&step?.accepted&&outcome?.arguments?.sketchId&&["draw_strokes","draw_program","review_sketch","undo_sketch_stroke","set_sketch_paper","finish_sketch"].includes(step.action))
        drawingActions.push({id:outcome.arguments.sketchId,action:step.action,programChange:step.action==="draw_program"&&/^(Added|Removed) (?:[1-9]\d* drawing marks|group )/.test(outcome.outcome??"")});
      observeEdits(before,step);
      if(cognitiveTrial&&step){
        // The production eligibility rule and commit transaction run against
        // this private copy. The bounded experiment transport replaces the
        // provider call only; it owns the additional output reservation.
        reviewingMemory=true;
        try{
          const review=await consolidatePersonalExperiences({...env,API_BUDGET_ENABLED:"false",MEMORY_MODEL:"gpt-6-luna",MEMORY_REASONING_EFFORT:"high"},new Date(ms));
          if(review){
            memoryBatches++;memoryProposals+=review.stored;memoryRejected+=review.excludedProposalCount??0;memoryScanned+=review.scanned;
            for(const p of review.proposals??[]){
              const row=db.prepare("SELECT id FROM consolidated_memories_v2 WHERE subject=?").get(p.subject);
              if(row)learnedIds.add(row.id);
            }
          }
        }catch{stop=stop??"memory_validation_error";}finally{reviewingMemory=false;}
      }
      // Never sleep. The copied scheduler advances in virtual time only.
      const due=Date.parse(db.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick);
      ms=Math.max(ms+(hourlyCadence&&request?120000:result.status==="action_in_progress"?2000:1000),
        result.status==="action_in_progress"?0:Math.min(due||0,ms+60000));
    }
    const stats=metrics(steps);
    const finished=!stop&&(engineeringTrial?ms>=deadline||requests.length===decisions:requests.length===decisions);
    const measured=genericReplay?requests.filter(r=>Number.isSafeInteger(r.input)):[];
    const sum=(key)=>measured.reduce((total,r)=>total+(r[key]??0),0);
    const actionCache=genericReplay?{
      actionContract:"generic",
      plannerMode:actorOnly?"captured_plan_no_new_planner":"matched_hourly_planner",
      capturedActivePursuit:initial.hourlyPlanning?.status==="active",
      prefixVersions:new Set(requests.map(r=>r.prefixHash)).size,
      cacheUsage:measured.length?{calls:measured.length,input:sum("input"),cached:sum("cached"),output:sum("output"),
        cacheWrites:measured.every(r=>Number.isSafeInteger(r.cacheWrites))?sum("cacheWrites"):null,
        maxInput:Math.max(...measured.map(r=>r.input)),over6000:measured.filter(r=>r.input>6000).length,
        costMicropounds:sum("microGBP")}:null,
    }:{};
    const finalDrawing=initialDrawing?db.prepare("SELECT id,status,stroke_count,strokes_json,paper_color,intention FROM nimo_sketches WHERE id=?").get(initialDrawing.id):null;
    const createdDrawings=drawingReplay?db.prepare("SELECT id,status,stroke_count,strokes_json,paper_color,intention FROM nimo_sketches ORDER BY id").all().filter(d=>!initialArtIds.has(d.id)):[];
    const perPage=d=>({status:d.status,strokes:d.stroke_count,
      draws:drawingActions.filter(a=>a.id===d.id&&a.action==="draw_strokes").length,
      ...(programReplay?{programActions:drawingActions.filter(a=>a.id===d.id&&a.action==="draw_program").length,programChanges:drawingActions.filter(a=>a.id===d.id&&a.programChange).length,groups:new Set(JSON.parse(d.strokes_json).map(m=>m.programGroup).filter(Boolean)).size}:{}),
      reviews:drawingActions.filter(a=>a.id===d.id&&a.action==="review_sketch").length,
      undos:drawingActions.filter(a=>a.id===d.id&&a.action==="undo_sketch_stroke").length,
      paperChanges:drawingActions.filter(a=>a.id===d.id&&a.action==="set_sketch_paper").length});
    if(finalDrawing&&artworkSink)await artworkSink(arm,finalDrawing,true);
    if(artworkSink)for(const d of createdDrawings)await artworkSink(arm,d,false);
    const drawing=drawingReplay?{initialStrokes:initialDrawing.stroke_count,finalStrokes:finalDrawing?.stroke_count??null,
      finalStatus:finalDrawing?.status??null,initialPage:finalDrawing?perPage(finalDrawing):null,additionalPages:createdDrawings.map(perPage),actionFailures:steps.filter(s=>!s.accepted).length,draws:steps.filter(s=>s.accepted&&s.action==="draw_strokes").length,
      reviews:steps.filter(s=>s.accepted&&s.action==="review_sketch").length,
      undos:steps.filter(s=>s.accepted&&s.action==="undo_sketch_stroke").length,
      paperChanges:steps.filter(s=>s.accepted&&s.action==="set_sketch_paper").length,
      images:requests.reduce((n,r)=>n+r.imageCount,0),
      maxInput:paid&&requests.some(r=>Number.isSafeInteger(r.input))?Math.max(...requests.filter(r=>Number.isSafeInteger(r.input)).map(r=>r.input)):null,
      over6000:paid?requests.filter(r=>r.input>6000).length:null}:null;
    const trialSummary=cognitiveTrial?{
      plannerModel:cognitiveTrial.plannerModel,memoryModel:cognitiveTrial.memoryModel,
      memoryBatches,memoryProposals,memoryRejected,memoryScanned,
      learnedOrRevised:learnedIds.size,recalledLearnedOrRevised:recalledIds.size,recallTurns,recallAccepted,
      initialMemoryCount,finalMemoryCount:db.prepare("SELECT count(*) n FROM consolidated_memories_v2 WHERE category!='knowledge' AND status IN ('tentative','established')").get().n,
      finishedArtifacts:Object.fromEntries(Object.entries(finishedArtifacts()).map(([k,v])=>[k,v-initialFinished[k]])),
      memoryCalls,proofPlans:plannerCalls.filter(c=>c.hasProof).length,
      receiptCounts:Object.fromEntries(db.prepare("SELECT action,count(*) n FROM events WHERE id>? AND action IN ('SKETCH_FINISHED','HARVEST_CROP_OK','WEBSITE_RELEASE_COMMITTED','WRITE_JOURNAL','CREATED_TOOL_TEST_REQUESTED','GALLERY_ARTWORK_HUNG','WILDFLOWER_PATCH_MOVED','PLANT_SEED_OK','PROJECT_UPDATED') GROUP BY action").all(startEvent).map(x=>[x.action,x.n])),
    }:null;
    return {mode:paid?"model":"scripted",arm,snapshot:sha256(sql),capturedAt,
      settings:sha256(JSON.stringify(vars)),model:vars.OPENAI_MODEL,requested:decisions,
      initialGoal:!!initial.currentGoal,initialQueue:!!initial.actionSequence,resumedAt,initiallyEnabled,initialJourney,resumedManualCopy:resumeCopy&&!initiallyEnabled,
      stop:stop??(finished?"complete":"time_limit"),waits,simulatedSeconds:(ms-(engineeringTrial?Date.parse(resumedAt):start))/1000,
      decisions:requests.length,rejected:requests.filter(r=>r.status==="model_error").length,
      ...stats,...editSummary(),...actionCache,...(trialSummary?{cognitiveTrial:trialSummary}:{}),...(drawing?{drawing}:{}),plans,plannerCalls,pursuitClosures,microGBP:budget?.total??null,
      microGBPPerOutput:paid&&stats.outputs&&finished?budget.total/stats.outputs:null,requests,steps};
  }finally{
    globalThis.Date=RealDate;globalThis.fetch=send;Object.assign(console,output);
    db.close();busy=false;
  }
}

// Pick one observable symptom before running the control. A failed match
// stops the comparison before spending anything on a candidate.
export async function compare(options,gate){
  if(gate==="drawing-program"){
    const cap=options.paidCapPence;
    if(cap!==undefined&&(!Number.isSafeInteger(cap)||cap<2||cap>100||cap%2!==0))throw Error("Program comparison needs even positive pence, at most £1 total");
    const arms=[];
    for(const arm of programArms)arms.push(await replay({...options,arm,paidCapPence:cap===undefined?undefined:cap/2}));
    return {gate,capPence:cap??null,arms,comparable:arms.every(a=>a.mode==="model"&&a.stop==="complete"&&a.decisions===arms[0].decisions&&a.snapshot===arms[0].snapshot),microGBP:cap===undefined?null:arms.reduce((n,a)=>n+a.microGBP,0)};
  }
  if(gate==="drawing-feedback"){
    const cap=options.paidCapPence;
    if(cap!==undefined&&(!Number.isSafeInteger(cap)||cap<4||cap>100||cap%4!==0))throw Error("Drawing comparison needs a multiple of four pence, at most £1 total");
    const arms=[];
    for(const arm of drawingArms)arms.push(await replay({...options,arm,paidCapPence:cap===undefined?undefined:cap/4}));
    return {gate,capPence:cap??null,arms,comparable:arms.every(a=>a.mode==="model"&&a.stop==="complete"&&a.decisions===arms[0].decisions&&a.snapshot===arms[0].snapshot),
      microGBP:cap===undefined?null:arms.reduce((n,a)=>n+a.microGBP,0)};
  }
  if(gate==="generic-actions"||gate==="generic-actor"){
    throw Error("Legacy action comparison retired: replay equivalent snapshots on separate revisions");
  }
  if(gate==="world-editing"){
    const copy=importSnapshot(options.sql);
    let patchCount;
    try{patchCount=copy.prepare("SELECT count(*) n FROM wildflower_patches").get().n;}finally{copy.close();}
    if(patchCount!==12)return {gate,matched:false,patchCount,reason:"expected 12 patches"};
    const cap=options.paidCapPence;
    // Exactly equal independent budgets; never borrow between arms.
    if(cap!==undefined&&(!Number.isSafeInteger(cap)||cap<2||cap%2!==0))throw Error("World-editing comparison needs an even positive total pence cap");
    const each=cap===undefined?undefined:cap/2;
    const control=await replay({...options,arm:"world-editing-control",paidCapPence:each,hourlyCadence:true});
    const candidate=await replay({...options,arm:"world-editing",paidCapPence:each,hourlyCadence:true});
    const completed=control.stop==="complete"&&candidate.stop==="complete"&&control.decisions===candidate.decisions&&
      control.plans.length>=2&&candidate.plans.length>=2&&control.snapshot===candidate.snapshot;
    return {gate,matched:true,patchCount,capPence:cap??null,control,candidate,comparable:completed&&control.mode==="model"};
  }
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
      "paid-cap-pence":{type:"string"},"hourly-compare":{type:"boolean"},"hourly-only":{type:"boolean"},"generic-actor":{type:"boolean"},"generic-actions":{type:"boolean"},compare:{type:"string"},"resume-awake":{type:"boolean"},"resume-copy":{type:"boolean"},
    }});
    const opts={sql:readFileSync(values.snapshot,"utf8"),capturedAt:values.at,
      decisions:Number(values.decisions),resumeAwake:values["resume-awake"],resumeCopy:values["resume-copy"],paidCapPence:values["paid-cap-pence"]===undefined?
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
    else if(values["generic-actor"]||values["generic-actions"])report=await replay({...opts,hourlyCadence:true,arm:values["generic-actor"]?"generic-actor":"generic-actions"});
    else report=values.compare?await compare(opts,values.compare):await replay(opts);
    process.stdout.write(JSON.stringify(report,null,2)+"\n");
    if((report.arms??[report.control??report,report.candidate]).some(r=>r&&r.stop!=="complete"))process.exitCode=2;
  }catch{
    // SQL errors and model responses can contain private snapshot text.
    console.error("Replay failed. Check trusted SQL snapshot, UTC capture time, decision limit and mode.");
    process.exitCode=1;
  }
}
