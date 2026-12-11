import type {Env} from "../bindings";
import {readNeedEvidence} from "../memory";
import {quote} from "../api-budget";
import {dynamicAppraise,dimensions,type Experience,type AppraisalProvider} from "./dynamic-appraisal";
import {initialAffect,updateExperientialAffect,type AffectState} from "./engine";

export const AFFECT_LIMIT=50_000; // integer micro-pounds, UTC day
const MODEL="gpt-6-luna";
type EventRow={id:number;created_at:string;action:string;content:string;context_json:string|null;outcome_json:string|null;kind:string};
const select="SELECT e.id,e.created_at,e.action,e.content,e.kind,ep.context_json,ep.outcome_json FROM events e LEFT JOIN episodic_memory ep ON ep.event_id=e.id";
export function asExperience(row:EventRow):Experience|null{
 const a=row.action??"";
 if(row.kind!=="tool"||!a)return null;
 if(!row.context_json&&!["ORACLE_ANSWER","SKETCH_REVIEWED","TERMINAL_DRAFT_SAVED","RESTED","GALLERY_ARTWORK_HUNG","TRAVEL_OK","TRAVEL_ERROR"].includes(a))return null;
 const context=JSON.parse(row.context_json??"{}") as {intention?:string|null};
 const at=Date.parse(row.created_at);
 if(!Number.isFinite(at))return null;
 const status=a==="ORACLE_ASK"||a==="TRAVEL_START"||a==="SELL_QUANTITY_REQUEST"?"pending":/Object journey did not complete|Model decision failed/i.test(row.content)?"infrastructure_error":"observed";
 let needEffects:Experience["needEffects"];
 if(row.outcome_json){
  // Structured measurements are engine-owned; never recover scores from journal prose.
  let outcome:unknown;
  try { outcome=JSON.parse(row.outcome_json); } catch { /* no trusted measurement */ }
  if(outcome){
   const effects=readNeedEvidence(JSON.stringify([{eventId:row.id,action:a,outcome}]))
     .map(({eventId:_,...effect})=>effect);
   if(effects.length)needEffects=effects;
  }
 }
 return {id:String(row.id),at,action:a,outcome:row.content.slice(0,480),intention:typeof context.intention==="string"?context.intention.slice(0,180):undefined,needEffects,status};
}
const obj=(properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
const schema=obj({scores:obj(Object.fromEntries(dimensions.map(d=>[d,{type:["number","null"]}]))),evidence:obj(Object.fromEntries(dimensions.map(d=>[d,{type:"array",items:{type:"string"}}]))),explanation:obj(Object.fromEntries(dimensions.map(d=>[d,{type:"string"}]))),progressBasis:{anyOf:[{type:"null"},obj({metric:{type:"string"},direction:{type:"string",enum:["increase","decrease"]}})]}});
export function appraisalRequest(system:string,input:string){return JSON.stringify({model:MODEL,reasoning_effort:"none",max_completion_tokens:1400,messages:[{role:"system",content:system},{role:"user",content:input}],response_format:{type:"json_schema",json_schema:{name:"affect_appraisal",strict:true,schema}}});}
export async function runLiveAffect(env:Env,now=new Date()){
 if(env.AFFECT_SHADOW_ENABLED!=="true"||!env.OPENAI_API_KEY)return;
 const db=env.DB,day=now.toISOString().slice(0,10);
 const cursor=await db.prepare("SELECT event_id,stopped FROM affect_shadow_cursor WHERE id=1").first<{event_id:number;stopped:number}>();
 if(!cursor||cursor.stopped)return;
 // Never overlap a paid appraisal with another cron; stale claims are closed
 // without retry, retaining their full reservation. Timeout exceeds fetch cap.
 await db.prepare("UPDATE affect_shadow_live SET status='error',error='Expired claim; no retry' WHERE status='claimed' AND claimed_at<?").bind(now.getTime()-120000).run();
 const busy=await db.prepare("SELECT event_id FROM affect_shadow_live WHERE status='claimed' LIMIT 1").first();
 if(busy)return;
 // Bounded scan, including non-tool rows so an idle cursor can advance.
 const rows=(await db.prepare(select+" WHERE e.id>? AND e.created_at<=? ORDER BY e.id LIMIT 32").bind(cursor.event_id,new Date(now.getTime()-60000).toISOString()).all<EventRow>()).results;
 if(!rows.length)return;
 const row=rows.find(r=>asExperience(r)?.status==="observed");
 const through=row?.id??rows[rows.length-1].id;
 if(!row){await db.prepare("UPDATE affect_shadow_cursor SET event_id=? WHERE id=1 AND event_id=?").bind(through,cursor.event_id).run();return;}
 const current=asExperience(row)!;
 // Recover a crash between reserving a call and advancing the cursor; never rebill.
 const existing=await db.prepare("SELECT event_id FROM affect_shadow_live WHERE event_id=?").bind(row.id).first();
 if(existing){await db.prepare("UPDATE affect_shadow_cursor SET event_id=? WHERE id=1 AND event_id=?").bind(row.id,cursor.event_id).run();return;}
 let history=(await db.prepare(select+" WHERE e.id<? AND e.kind='tool' ORDER BY e.id DESC LIMIT 48").bind(row.id).all<EventRow>()).results.reverse().map(asExperience).filter((e):e is Experience=>e!==null&&e.at<current.at).slice(-24);
 // Keep the exact serialized input under the appraisal context byte ceiling.
 while(history.length&&new TextEncoder().encode(JSON.stringify({current,history,memories:[]})).length>15000)history=history.slice(1);
 // Reservation is calculated from the exact request before any network I/O.
 // The conditional claim serializes calls; cursor recovery handles interrupted writes.
 let claimed=false,reserve=0,inputTokens:number|undefined,outputTokens:number|undefined;
 const provider:AppraisalProvider={model:MODEL,async complete(system,input){
  const body=appraisalRequest(system,input);reserve=quote(body).reserve;
  const claim=await db.prepare(`INSERT INTO affect_shadow_live(event_id,observed_at,action,status,day,charged,model,claimed_at)
    SELECT ?,?,?,'claimed',?,?,?,?
    WHERE EXISTS(SELECT 1 FROM affect_shadow_cursor WHERE id=1 AND event_id=? AND stopped=0)
    AND NOT EXISTS(SELECT 1 FROM affect_shadow_live WHERE status='claimed')
    AND NOT EXISTS(SELECT 1 FROM api_budget_stop)
    AND (SELECT COALESCE(SUM(charged),0) FROM affect_shadow_live WHERE day=?)+?<=?
    ON CONFLICT(event_id) DO NOTHING RETURNING event_id`).bind(row.id,current.at,current.action,day,reserve,MODEL,now.getTime(),cursor.event_id,day,reserve,AFFECT_LIMIT).first<{event_id:number}>();
  if(!claim)throw Error("Affect claim unavailable");
  claimed=true;
  await db.prepare("UPDATE affect_shadow_cursor SET event_id=? WHERE id=1 AND event_id=?").bind(row.id,cursor.event_id).run();
  const response=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+env.OPENAI_API_KEY,"Content-Type":"application/json"},body,signal:AbortSignal.timeout(45000)});
  if(!response.ok)throw Error("Appraisal HTTP "+response.status);
  const result=await response.json() as {usage?:{prompt_tokens?:number;completion_tokens?:number};choices?:{finish_reason:string;message:{content:string}}[]};
  inputTokens=result.usage?.prompt_tokens;outputTokens=result.usage?.completion_tokens;
  if(result.choices?.[0]?.finish_reason!=="stop"||!result.choices[0].message.content)throw Error("Incomplete appraisal");
  return JSON.parse(result.choices[0].message.content);
 }};
 let appraisal:Awaited<ReturnType<typeof dynamicAppraise>>=null,error:string|null=null;
 try{appraisal=await dynamicAppraise({current,history},provider);}catch(e){error=e instanceof Error?e.message.slice(0,180):"Appraisal failed";}
 if(!claimed)return; // budget exhaustion or another worker: no spend or state mutation
 const prior=await db.prepare("SELECT state_json FROM affect_shadow_live WHERE event_id<? AND state_json IS NOT NULL ORDER BY event_id DESC LIMIT 1").bind(row.id).first<{state_json:string}>();
 const previous=prior?JSON.parse(prior.state_json) as AffectState:initialAffect(current.at);
 const next=updateExperientialAffect(previous,Math.max(current.at,previous.updatedAt),appraisal?.scores);
 const validUsage=Number.isSafeInteger(inputTokens)&&Number.isSafeInteger(outputTokens)&&inputTokens!>=0&&outputTokens!>=0;
 const charged=validUsage?Math.ceil(1.25*(inputTokens!*.1+outputTokens!*.5)):reserve;
 const applied=appraisal&&Object.values(appraisal.scores).some(v=>v!==null);
 const writes=[db.prepare("UPDATE affect_shadow_live SET status=?,charged=?,state_json=?,appraisal_json=?,error=?,input_tokens=?,output_tokens=? WHERE event_id=? AND status='claimed'").bind(error?"error":applied?"applied":"skipped",charged,JSON.stringify(next),appraisal?JSON.stringify(appraisal):null,error,inputTokens??null,outputTokens??null,row.id)];
 if(charged>reserve)writes.push(db.prepare("UPDATE affect_shadow_cursor SET stopped=1 WHERE id=1"));
 await db.batch(writes);
}
export async function affectHistory(env:Env,now=new Date()){
 if(env.AFFECT_SHADOW_ENABLED!=="true")return {enabled:false,rows:[]};
 const day=now.toISOString().slice(0,10);
 const rows=(await env.DB.prepare("SELECT event_id,observed_at,action,status,charged,model,state_json,appraisal_json,error FROM affect_shadow_live ORDER BY event_id DESC LIMIT 200").all<{event_id:number;observed_at:number;action:string;status:string;charged:number;model:string;state_json:string|null;appraisal_json:string|null;error:string|null}>()).results;
 const budget=await env.DB.prepare("SELECT COALESCE(SUM(charged),0) AS charged FROM affect_shadow_live WHERE day=?").bind(day).first<{charged:number}>();
 const cursor=await env.DB.prepare("SELECT event_id,stopped FROM affect_shadow_cursor WHERE id=1").first<{event_id:number;stopped:number}>();
 return {enabled:true,day,limit:AFFECT_LIMIT,charged:budget?.charged??0,cursor,rows:rows.map(({state_json,appraisal_json,...r})=>({...r,state:state_json?JSON.parse(state_json):null,appraisal:appraisal_json?JSON.parse(appraisal_json):null}))};
}
