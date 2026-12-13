import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import {fitDecisionRequest,scoreStallTurn} from "./stall-screen.mjs";
import { initialiseSnapshotClock } from "./snapshot-clock.mjs";
import { sha256 } from "./snapshot-envelope.mjs";
import { setTimeout } from "node:timers/promises";
import { loadWorldWorker, sqliteAdapter } from "./isolated-world.mjs";

// Keep diagnostics to the Worker’s fixed codes. Never log the response or trace text.
const rejectedResponseCodes=new Set([
  "provider_response_invalid","missing_tool_call","multiple_tool_calls","tool_arguments_invalid",
  "plan_unavailable","plan_first_step_unavailable","plan_length_invalid","plan_step_invalid",
  "structured_thought_invalid","structured_thought_invalid_fields","structured_thought_invalid_text",
  "reflection_commitment_invalid","reflection_follow_through_unavailable",
  "structured_thought_invalid_evidence","structured_thought_unavailable","intention_update_invalid",
  "intention_update_invalid_fields","intention_update_invalid_goal","intention_update_invalid_evidence",
  "sketch_input_invalid","observe_unavailable","decision_empty","decision_json_invalid","decision_validation_failed",
]);
const knownFailureCodes=new Set([...rejectedResponseCodes,
  "provider_request_failed","provider_http_error","decision_internal_error"]);
function traceFailureCode(trace){
  try {
    const code=JSON.parse(trace?.metadata??"null")?.reasonCode;
    if(knownFailureCodes.has(code))return code;
  }catch{}
  return "unknown";
}

export function importSnapshot(sql){
  // A D1 export can insert child rows before parents. Runtime writes use
  // foreign-key enforcement once the dump and the local migration are loaded.
  const sqlite=new DatabaseSync(":memory:",{enableForeignKeyConstraints:false});
  sqlite.exec(sql);
  const hasKind=sqlite.prepare("SELECT 1 FROM pragma_table_info('consolidated_memories_v2') WHERE name='memory_kind'").get();
  if(!hasKind){
    const migration=new URL("../migrations/034_experiential_memory.sql",import.meta.url);
    sqlite.exec(readFileSync(migration,"utf8"));
  }
  const schema=new URL("../migrations/035_structured_thoughts.sql",import.meta.url);
  sqlite.exec(readFileSync(schema,"utf8"));
  sqlite.exec("PRAGMA foreign_keys=ON");
  return sqlite;
}

async function run({snapshot,output,offline,preflight,capturedAt,privateOutput}){
  const log=console.log.bind(console);
  const stallScreen=process.env.SNAPSHOT_STALL_SCREEN==="true";
  const queueCheck=process.env.SNAPSHOT_VERIFY_QUEUE==="true";
  const scenario=process.env.SNAPSHOT_SCENARIO??"journal";
  const originalFetch=globalThis.fetch;
  const key=process.env.OPENAI_API_KEY;
  if(!offline && !key)throw Error("Missing OpenAI API key");
  const bytes=readFileSync(snapshot);
  const sqlite=importSnapshot(bytes.toString("utf8"));
  const {tick,resumeJourney,advanceJourney}=await loadWorldWorker();
  const DB=sqliteAdapter(sqlite);
  const start=JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  const getPosition=()=>sqlite.prepare("SELECT x+1 AS x,y+1 AS y FROM world_position WHERE id=1").get();
  const count=table=>sqlite.prepare(`SELECT count(*) AS count FROM ${table}`).get().count;
  const eventMax=sqlite.prepare("SELECT COALESCE(MAX(id),0) AS id FROM events").get().id;
  const traceMax=sqlite.prepare("SELECT COALESCE(MAX(id),0) AS id FROM action_trace").get().id;
  const initial={
    snapshotSha256:sha256(bytes),schemaVersion:35,
    startedAt:new Date().toISOString(),tickCount:start.tickCount,
    position:getPosition(),storedFullness:typeof start.emotions.hunger==="number"?100*(1-start.emotions.hunger):null,
    curiosity:start.emotions.curiosity,hasIntention:Boolean(start.currentGoal),
    journey:sqlite.prepare("SELECT status FROM world_journey WHERE id=1").get().status,
    autonomousEnabled:Boolean(sqlite.prepare("SELECT autonomous_enabled FROM world_control WHERE id=1").get().autonomous_enabled),
    memories:count("consolidated_memories_v2"),journalEvents:count("events"),fruitCount:count("world_food_inventory"),
    documents:count("documents"),sketches:count("nimo_sketches"),coins:sqlite.prepare("SELECT coins FROM vending_state WHERE id=1").get().coins,
  };
  // Explicitly wake only the disposable clone. Preserve its intention, needs,
  // inventory, world history and current journey.
  const clock=initialiseSnapshotClock(sqlite,capturedAt,new Date().toISOString());
  await resumeJourney(DB,new Date(clock.startedAt));
  const calls=[], decisions=[], recall=[], reviews=[], attempts=[], privateTrace=[];
  let firstContext=null;
  const stallProgress=[], promptSizes=[];
  let guardFailure=null;
  let spendNano=0;
  const armLimitNano=queueCheck?(Number(process.env.DECISIONS)===20?13_000_000:28_000_000):null;
  const generationBill=(usage,reserved)=>{
    if(!Number.isSafeInteger(usage?.input_tokens)||!Number.isSafeInteger(usage?.output_tokens))return reserved;
    const info=usage.input_tokens_details??{};
    const cacheRead=info.cached_tokens??0, writes=info.cache_write_tokens??0;
    const w12=info.cache_write_tokens_details?.ttl_12h_tokens??0;
    return Math.round((usage.input_tokens-cacheRead-writes)*100+cacheRead*10+(writes-w12)*125+w12*250+usage.output_tokens*500);
  };
  const thoughts=[],thoughtExposure=[],intentions=[];
  const getMemory=sqlite.prepare("SELECT id,subject,statement,memory_kind,confidence,status,updated_at FROM consolidated_memories_v2 WHERE subject=?");
  const getDecisionTrace=sqlite.prepare("SELECT id,status,result,metadata FROM action_trace WHERE id>? AND kind='decide' ORDER BY id DESC LIMIT 1");
  const target=offline?1:Number(process.env.DECISIONS||50);
  let primary=0;
  let primaryResponse=null;
  let failedDecision=null;
  const decisionFailures=[];
  const tolerateRejections=process.env.SNAPSHOT_TOLERATE_REJECTIONS==="true";
  let finished=false;
  let requestPreflight=false;
  const env={DB,OPENAI_API_KEY:offline?"offline-placeholder":key,OPENAI_MODEL:"gpt-6-luna",
    MEMORY_CONSOLIDATION_ENABLED:stallScreen?"false":"true",STRUCTURED_THINKING:process.env.STRUCTURED_THINKING,INTENTION_PROGRESS:process.env.INTENTION_PROGRESS,
    // Match the live flag set in wrangler.toml; arms differ only in
    // REPETITION_SUMMARY.
    COMPACT_CONTEXT:process.env.COMPACT_CONTEXT||"true",
    ACTION_SEQUENCES:process.env.ACTION_SEQUENCES||"true",
    INTEGRATED_ACTION_QUEUE:process.env.INTEGRATED_ACTION_QUEUE||"true",
    REFLECTION_COMMITMENTS:process.env.REFLECTION_COMMITMENTS||"true",
    REFLECTION_FOLLOW_THROUGH:process.env.REFLECTION_FOLLOW_THROUGH||"true",
    REPETITION_SUMMARY:process.env.REPETITION_SUMMARY};
  const mute=()=>{};
  console.error=mute;
  console.warn=mute;
  console.log=(tag,raw)=>{
    // Do not publish historical records, text arguments, thoughts, intentions,
    // requests, literal queries, or excerpts in a GitHub workflow artifact.
    if(!["NIMO_DECISION_OUTCOME","NIMO_RECALL","NIMO_CONSOLIDATION","NIMO_STRUCTURED_THOUGHT","NIMO_INTENTION_PROGRESS"].includes(tag))return;
    const data=JSON.parse(raw);
    if(privateOutput)privateTrace.push({tag,data});
    if(tag==="NIMO_INTENTION_PROGRESS"){
      const {decisionKey,before,after,update,newestAttempt}=data;
      intentions.push({decisionKey,changed:before!==after,hasIntention:Boolean(after),
        operation:update?.operation??null,evidenceEventIds:update?.evidenceEventIds??[],
        attemptStatus:newestAttempt?.status??null});
      return;
    }
    if(tag==="NIMO_STRUCTURED_THOUGHT"){
      const {decisionKey,eventId,purpose,nextStep,evidenceEventIds}=data;
      thoughts.push({decisionKey,eventId,purpose,hasNextStep:nextStep!==null,evidenceEventIds});
      return;
    }
    if(tag==="NIMO_RECALL"){
      const memories=data.ids.length?sqlite.prepare(`SELECT id,updated_at,memory_kind AS kind FROM consolidated_memories_v2
        WHERE id IN (${data.ids.map(()=>"?").join(",")})`).all(...data.ids):[];
      recall.push({...data,memories});return;
    }
    if(tag==="NIMO_CONSOLIDATION"){
      const {from,through,proposals}=data;
      reviews.push({from,through,proposals:proposals.map(({subject,operation,kind,evidenceIds,contradicts})=>{
        const stored=getMemory.get(subject);
        return {operation,kind,evidenceIds,contradicts,memoryId:stored?.id,
          revisionAt:stored?.updated_at,status:stored?.status,confidence:stored?.confidence};
      })});
      return;
    }
    const {decisionKey,action,tool,eventId,failed,fullness,curiosity}=data;
    const row={decisionKey,at:data.at,traceId:getDecisionTrace.get(traceMax)?.id,action,tool,eventId,failed,fullness,curiosity,
      hasIntention:Boolean(data.intention),intentionChanged:data.intention!==data.goal,
      outcomeKind:data.experience?.type??null,
      ...(["plan_step_invalid","plan_length_invalid"].includes(data.sequenceTailDropped)
        ?{sequenceTailDropped:data.sequenceTailDropped}:{})};
    if(tool==="travel_to"){
      row.attempted={x:data.arguments.x,y:data.arguments.y};
      row.from=getPosition();
      if(failed){
        try {row.failureCode=JSON.parse(data.outcome).reason;} catch {}
      }
    }
    if(tool==="eat_fruit" && data.experience?.type==="eating"){
      const {subject,before,after,censored}=data.experience;
      row.eating={fruit:subject,beforeFullness:100-before,afterFullness:100-after,censored};
    }
    decisions.push(row);
  };
  globalThis.fetch=async (url,init)=>{
    const {origin,pathname}=new URL(url);
    if(origin!=="https://api.openai.com" || !["/v1/responses","/v1/chat/completions"].includes(pathname)){
      throw Error("Unexpected outbound request");
    }
    let request=JSON.parse(init.body);
    const mainDecision=pathname==="/v1/responses"&&request.model===env.OPENAI_MODEL;
    if(mainDecision && ++primary>target)throw Error("Decision budget exceeded");
    if(mainDecision){
      const queueOffered=Array.isArray(request.tools)&&request.tools.some(t=>["decide_turn","plan_actions"].includes(t.name));
      if(queueCheck&&primary===1&&!request.tools?.some(t=>t.name==="decide_turn"))throw Error("Integrated queue missing in preflight");
      if(stallScreen&&!queueCheck&&(!Array.isArray(request.tools)||queueOffered)){
        throw Error("The 50-attempt stall screen requires single-action tools");
      }
      primaryResponse=null;
      const context=JSON.parse(request.input.split("\n\n",3)[1]);
      if(context.latestThinking?.purpose)thoughtExposure.push({ordinal:primary,eventId:context.latestThinking.id});
      if(primary===1)firstContext={needsPercent:context.needsPercent,position:context.perception.position,hasIntention:Boolean(context.currentIntention)};
      if(stallScreen&&primary===1){
        const expected=env.REPETITION_SUMMARY==="true";
        const firstCounts=context.repetition?.activityCounts;
        const expectedCounts=scenario==="journal"?firstCounts?.writing===12:
          scenario==="alternating"?firstCounts?.reflecting===6&&firstCounts?.exploring===6:
          scenario==="healthy-sketch"?firstCounts?.drawing===1&&context.sketchbook?.active?.id===1:false;
        if(context.recentExperiences?.length!==1||
           (expected?!expectedCounts:("repetition" in context))){
          throw Error("Unexpected stalled fixture or arm context");
        }
        firstContext.historyCheck={rawEvents:1,queueEnabled:queueOffered,summaryEnabled:expected,scenario};
      }
      if(primary===1 && initial.journey==="idle" && initial.storedFullness!==null && Math.abs(initial.storedFullness-context.needsPercent.fullness)>1){
        throw Error("First decision did not preserve stored fullness");
      }
    }
    if(mainDecision && privateOutput)privateTrace.push({kind:"decision-request",ordinal:primary,request});
    if(preflight && mainDecision){
      // Test the real snapshot up to request construction. Do not fabricate
      // an action: the live menu may only offer context-dependent choices.
      if(!Array.isArray(request.tools)||!request.tools.length)throw Error("No offered tools in preflight");
      requestPreflight=true;
      return Response.json({status:"completed",output:[]});
    }
    if(offline){
      if(!mainDecision)return Response.json({choices:[{message:{content:'{"reviewSummary":"","memories":[]}'}}]});
      const thinkArgs=env.STRUCTURED_THINKING==="true"
        ?{purpose:"reflection",assessment:"Offline smoke test.",nextStep:null,evidenceEventIds:[],intentDisposition:"keep"}
        :{text:"Offline smoke test.",intentDisposition:"keep"};
      const queue=request.tools.find(t=>t.name==="decide_turn");
      if(queue){
        // Integrated queue wraps every action in one tool; pick the think
        // variant (or the simplest offered action) as the immediate step.
        const variants=queue.parameters.properties.now.anyOf;
        const variant=variants.find(v=>v.properties.action.enum.includes("think"))
          ??variants.find(v=>v.properties.action.enum.includes("reply"))
          ??variants[0];
        const action=variant.properties.action.enum[0];
        const fillValue=prop=>{
          if(prop.enum)return prop.enum.includes("keep")?"keep"
            :prop.enum.includes("none")?"none":prop.enum[0];
          if(prop.anyOf)return fillValue(prop.anyOf[0]);
          const types=[].concat(prop.type??[]);
          if(types.includes("null"))return null;
          if(types.includes("array"))return [];
          if(types.includes("object")||prop.properties)
            return Object.fromEntries(Object.entries(prop.properties??{})
              .map(([k,v])=>[k,fillValue(v)]));
          if(types.includes("number")||types.includes("integer"))return 0;
          if(types.includes("boolean"))return false;
          return "Offline smoke test.";
        };
        const fill=(key,prop)=>{
          if(key==="action")return action;
          if(action==="think"&&key in thinkArgs)return thinkArgs[key];
          return fillValue(prop);
        };
        const now=Object.fromEntries(Object.entries(variant.properties)
          .map(([key,prop])=>[key,fill(key,prop)]));
        return Response.json({output:[{type:"function_call",name:"decide_turn",
          arguments:JSON.stringify({now,next:[]})}]});
      }
      const tool=request.tools.find(t=>t.name==="reply")??request.tools.find(t=>t.name==="think");
      return Response.json({output:[{type:"function_call",name:tool.name,arguments:JSON.stringify(
        tool.name==="reply"?{text:"Offline smoke test.",replyIntent:null,intentDisposition:"keep"}
           :thinkArgs)}]});
    }
    let reserved=0;
    if(stallScreen){
      if(!mainDecision)throw Error("Auxiliary generation is disabled for the stall screen");
      try{
        const fitted=await fitDecisionRequest(request,async payload=>{
          const {model,input,tools,tool_choice,parallel_tool_calls,reasoning}=payload;
          const response=await originalFetch("https://api.openai.com/v1/responses/input_tokens",{
            ...init, body:JSON.stringify({model,input,tools,tool_choice,parallel_tool_calls,reasoning}),
          });
          if(!response.ok)throw Error("Input token count failed (HTTP "+response.status+")");
          return (await response.json()).input_tokens;
        });
        // Bound each arm before sending. Reserve full output plus worst case 30m cache writes.
        reserved=fitted.tokens*125+request.max_output_tokens*500;
        if(armLimitNano!==null&&spendNano+reserved>armLimitNano)throw Error("Experiment spend cap would be exceeded");
        promptSizes.push({ordinal:primary,...{tokens:fitted.tokens,trimmed:fitted.trimmed}});
        request=fitted.request;
        init={...init,body:JSON.stringify(request)};
      }catch(error){
        const safe=String(error?.message??"");
        guardFailure=/^Input token count failed \(HTTP \d{3}\)$/.test(safe)||safe==="Decision input remains above 6000 after compacting"||safe==="Experiment spend cap would be exceeded"
          ? safe : "Input token count unavailable";
        log(`Stopped before generation: ${guardFailure}`);
        throw Error(guardFailure);
      }
    }
    if(armLimitNano!==null&&mainDecision)spendNano+=reserved;
    const response=await originalFetch(url,init);
    const body=await response.clone().json().catch(()=>null);
    if(armLimitNano!==null&&mainDecision)spendNano+=generationBill(body?.usage,reserved)-reserved;
    if(mainDecision && privateOutput){
      // Keep function arguments as received, including invalid JSON. Avoid
      // copying unrelated response items such as reasoning or assistant text.
      const output=Array.isArray(body?.output)?body.output:[];
      primaryResponse={status:response.status,parsedJson:body!==null,
        responseStatus:body?.status??null,incompleteReason:body?.incomplete_details?.reason??null,
        outputTypes:output.map(item=>item?.type??null),
        functionCalls:output.filter(item=>item?.type==="function_call")
          .map(({name,arguments:args})=>({name,args}))};
    }
    calls.push({model:request.model,endpoint:pathname,status:response.status,usage:body?.usage,decisionOrdinal:primary});
    return response;
  };
  function progressState(){
    return {strokes:countSketchStrokes.get().n,plotState:JSON.stringify(plotChanges.all())};
  }
  const countSketchStrokes=sqlite.prepare("SELECT COALESCE(SUM(stroke_count),0) AS n FROM nimo_sketches");
  const plotChanges=sqlite.prepare("SELECT id,planted_at,watered_at,crop FROM garden_plots ORDER BY id");
  const eventsAfter=sqlite.prepare("SELECT action FROM events WHERE id>? ORDER BY id");
  const highestEvent=sqlite.prepare("SELECT COALESCE(MAX(id),0) AS id FROM events");
  let scoredThrough=eventMax;
  try {
    while(attempts.length<target){
      const before=stallScreen?progressState():null;
      const previousTraceId=getDecisionTrace.get(traceMax)?.id??traceMax;
      const result=await tick(env,true);
      if(result.status==="action_in_progress"){
        await setTimeout(750);
        continue;
      }
      if(!["ok","model_error"].includes(result.status))throw Error("Unexpected decision status");
      attempts.push(result.status);
      if(stallScreen){
        const actions=eventsAfter.all(scoredThrough).map(row=>row.action);
        scoredThrough=highestEvent.get().id;
        const meal=result.status==="ok"?decisions.at(-1)?.eating:null;
        stallProgress.push({ordinal:attempts.length,
          verified:scoreStallTurn({actions,before,after:progressState(),meal})});
      }
      log(`${attempts.length}/${target} ${result.status}`);
      if(result.status==="model_error"){
        const trace=getDecisionTrace.get(previousTraceId);
        const reason=traceFailureCode(trace);
        if(preflight&&requestPreflight&&primary===1&&reason==="missing_tool_call"){
          log("Snapshot preflight passed: decision request built with no external call.");
          break;
        }
        const call=calls.findLast(c=>c.endpoint==="/v1/responses"&&c.model===env.OPENAI_MODEL&&c.decisionOrdinal===primary);
        const providerStatus=call?.status??null;
        failedDecision={ordinal:primary,traceId:trace?.id??null,reason,providerStatus};
        decisionFailures.push(failedDecision);
        if(privateOutput)privateTrace.push({kind:"decision-failure",...failedDecision,
          response:primaryResponse,diagnostic:trace?.status==="failed"?trace.result:null});
        log(`Decision rejected: ${reason} (HTTP ${providerStatus??"none"})`);
        const timeout=reason==="provider_request_failed"&&/timeout|timed out|aborted/i.test(String(trace?.result??""));
        const invalidReply=tolerateRejections&&providerStatus===200&&rejectedResponseCodes.has(reason);
        // Count rejected replies against the same fixed model-call budget.
        // Stop on provider/internal failures or too many unusable attempts.
        const consecutive=attempts.slice(-4).length===4&&attempts.slice(-4).every(s=>s==="model_error");
        if(offline||guardFailure||(!timeout&&!invalidReply)||decisionFailures.length>(stallScreen?7:3)||consecutive)throw Error("Model decision failed");
        log(`Continuing after model_error (${decisionFailures.length} so far)`);
      }
    }
    while((await advanceJourney(DB)).status==="travelling")await setTimeout(750);
    if(primary<target)throw Error("Decision budget mismatch");
    if(preflight && (!requestPreflight || attempts[0]!=="model_error" || decisionFailures.length)) {
      throw Error("Snapshot did not reach the expected preflight boundary");
    }
    finished=true;
  } finally {
    const travels=sqlite.prepare(`SELECT action, count(*) AS count FROM events
      WHERE id>? AND action IN ('TRAVEL_START','TRAVEL_OK','TRAVEL_ERROR') GROUP BY action`).all(eventMax);
    const final=JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
    const travelOutcomes=sqlite.prepare("SELECT id,action,content FROM events WHERE id>? AND action='TRAVEL_OK' ORDER BY id").all(eventMax)
      .map(({id,content})=>{
        const m=content.match(/arrived at \((\d+), (\d+)\) after (\d+) steps/);
        return {eventId:id,arrival:m?{x:Number(m[1]),y:Number(m[2]),steps:Number(m[3])}:null};
      });
    writeFileSync(output,JSON.stringify({initial,clock,firstContext,finished,stallScreen,stallProgress,promptSizes,guardFailure,scenario,estimatedCostUsd:armLimitNano===null?undefined:spendNano/1e9,
      fixtureSketchStatus:scenario==="healthy-sketch"?sqlite.prepare("SELECT status FROM nimo_sketches WHERE id=1").get()?.status??null:undefined,requestPreflight:preflight&&finished,failedDecision,decisionFailures,attempts,decisions,recall,reviews,calls,travels,travelOutcomes,thoughts,thoughtExposure,intentions,
      finalPosition:getPosition(),finalNeeds:{fullness:100*(1-final.emotions.hunger),curiosity:final.emotions.curiosity},
      finishedAt:new Date().toISOString()},null,2));
    if(privateOutput)writeFileSync(privateOutput,JSON.stringify(privateTrace),{mode:0o600});
  }
}

if(process.argv[1]?.endsWith("/snapshot-experiment.mjs")){
  const [snapshot,output,third,fourth]=process.argv.slice(2);
  // Capture timestamp is optional; an offline mode may sit in its position.
  const offlineFlags=["--offline","--preflight"];
  const flag=offlineFlags.includes(third)?third:fourth;
  const capturedAt=third&&!offlineFlags.includes(third)?third:new Date().toISOString();
  try {
    if(!snapshot||!output)throw Error("Provide a snapshot and output path");
    await run({snapshot,output,capturedAt,offline:offlineFlags.includes(flag),preflight:flag==="--preflight",privateOutput:offlineFlags.includes(flag)?undefined:flag});
  } catch {
    // Driver failures can carry raw model output or private data in errors.
    process.stdout.write("Snapshot experiment halted. Check the current workflow step and the redacted artifact.\n");
    process.exitCode=1;
  }
}
