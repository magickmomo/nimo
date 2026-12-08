import {londonHour} from "./sleep-schedule";
// Integer micro-pounds; conservative 1.25 GBP per USD including tax/FX buffer.
// Price snapshot: https://developers.openai.com/api/docs/pricing (2026-12-03).
export type BudgetEnv={
 DB:D1Database;
 API_BUDGET_ENABLED?:string;
 MEMORY_DAILY_LIMIT_MICROPOUNDS?:string;
 MEMORY_MONTHLY_LIMIT_MICROPOUNDS?:string;
};
type BudgetPurpose="cognition"|"memory"|"planner";
export const PLANNER_MODEL="gpt-6-astra", PLANNER_OUTPUT_MAX=600;
export const PLANNER_LIMITS={daily:120_000,monthly:1_000_000};
const PLANNER_INPUT_MAX=5_000, PLANNER_FRAMING=1024;
export class PlannerUnavailable extends Error {}
type Limits={daily:number;monthly:number};
function memoryLimits(env:BudgetEnv):Limits|null{
 const parse=(value?:string)=>value&&/^\d+$/.test(value)?Number(value):NaN;
 const daily=parse(env.MEMORY_DAILY_LIMIT_MICROPOUNDS),monthly=parse(env.MEMORY_MONTHLY_LIMIT_MICROPOUNDS);
 return Number.isSafeInteger(daily)&&daily>0&&Number.isSafeInteger(monthly)&&monthly>=daily?{daily,monthly}:null;
}
export const DAILY_LIMIT=250_000, MONTHLY_LIMIT=8_000_000;
const prices:Record<string,[number,number]>={"gpt-6-luna":[0.05,0.25],"gpt-4.1-mini":[0.4,1.6]};
export class BudgetBlocked extends Error {
 constructor(reason:string,public retryAt?:string,public status:"exhausted"|"paced"|"stopped"="stopped"){super(reason);this.name="BudgetBlocked";}
}
// Release the daily allowance over the UK waking day, with a one-hour head start.
// UTC accounting boundaries remain unchanged.
export function pacedLimit(now:Date){
 const minute=Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",minute:"2-digit"}).format(now));
 const hours=Math.max(0,Math.min(16,londonHour(now)+minute/60-6+1));
 return Math.floor(DAILY_LIMIT*hours/16);
}
export function budgetRetry(now:Date,daily:number,monthly:number,reserve:number,stopped:string|null){
 const nextDay=new Date(now);nextDay.setUTCHours(24,0,0,0);
 if(stopped)return new BudgetBlocked("API safety stop",new Date(now.getTime()+3600000).toISOString(),"stopped");
 if(monthly+reserve>MONTHLY_LIMIT){
  const nextMonth=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1));
  return new BudgetBlocked("Monthly API allowance exhausted",nextMonth.toISOString(),"exhausted");
 }
 if(daily+reserve>DAILY_LIMIT)return new BudgetBlocked("Daily API allowance exhausted",nextDay.toISOString(),"exhausted");
 // Find next minute with sufficient released allowance; do not spin the scheduler.
 let retry=new Date(Math.ceil((now.getTime()+1000)/60000)*60000);
 while(retry<nextDay&&pacedLimit(retry)<daily+reserve)retry=new Date(retry.getTime()+60000);
 return new BudgetBlocked("Waiting for paced API allowance",retry.toISOString(),"paced");
}
const micros=(input:number,output:number,price:[number,number])=>Math.ceil((input*price[0]+output*price[1])*1.25);
export function quote(body:string){
 const payload=JSON.parse(body) as {model:string;max_output_tokens?:number;max_tokens?:number;tools?:{type?:string}[]};
 const price=prices[payload.model], max=payload.max_output_tokens??payload.max_tokens;
 const bytes=new TextEncoder().encode(body).length;
 if(!price||!Number.isSafeInteger(max)||!max||max<1||max>2200||bytes>65536||payload.tools?.some(t=>t.type!=="function"))
  throw new BudgetBlocked("Unsupported model, tool or request size");
 // Text-only requests: UTF-8 byte count plus generous provider framing allowance.
 const reserve=micros(bytes+4096,max,price);
 return {model:payload.model,price,reserve};
}
// OpenAI Standard short context, 8 Dec 2026. Reserve at the higher
// cache-write input rate and use the existing tax/FX buffer. A conservative
// UTF-8 size bound includes the full payload/schema and provider framing.
function plannerQuote(body:string){
 const p=JSON.parse(body) as {model?:string;max_output_tokens?:number;service_tier?:string;tools?:{type?:string}[]};
 const bound=new TextEncoder().encode(body).length+PLANNER_FRAMING;
 if(p.model!==PLANNER_MODEL||p.max_output_tokens!==PLANNER_OUTPUT_MAX||p.service_tier!=="default"||
    !p.tools?.length||p.tools.some(t=>t.type!=="function")||bound>PLANNER_INPUT_MAX)
  throw new PlannerUnavailable("Planner model, request size, or service tier outside cap");
 const price:[number,number]=[12.5,50];
 return {model:p.model,price,reserve:micros(bound,PLANNER_OUTPUT_MAX,price)};
}
// Deploy the Worker before enabling ledger triggers, so every production
// reservation already verifies RETURNING rather than trigger-inflated metadata.
async function withBudgetRollup<T>(fast:()=>Promise<T>,legacy:()=>Promise<T>){
 try{return await fast();}
 catch(error){if(!/no such table:\s*api_budget_totals\b/i.test(String(error)))throw error;return legacy();}
}
export async function budgetSnapshot(db:D1Database,now=new Date(),purpose:BudgetPurpose="cognition",limits:Limits={daily:DAILY_LIMIT,monthly:MONTHLY_LIMIT}){
 const day=now.toISOString().slice(0,10),month=day.slice(0,7);
 const row=await withBudgetRollup(
  ()=>db.prepare("SELECT COALESCE((SELECT charged FROM api_budget_totals WHERE period=? AND purpose=?),0) AS daily, COALESCE((SELECT charged FROM api_budget_totals WHERE period=? AND purpose=?),0) AS monthly").bind(day,purpose,month,purpose).first<{daily:number;monthly:number}>(),
  ()=>db.prepare("SELECT COALESCE(SUM(CASE WHEN day=? THEN charged ELSE 0 END),0) AS daily, COALESCE(SUM(charged),0) AS monthly FROM api_budget_calls WHERE month=? AND purpose=?").bind(day,month,purpose).first<{daily:number;monthly:number}>()
 );
 const stop=await db.prepare("SELECT reason FROM api_budget_stop WHERE id=1").first<{reason:string}>();
 return {day,month,dailyMicropounds:row?.daily??0,monthlyMicropounds:row?.monthly??0,dailyLimit:limits.daily,monthlyLimit:limits.monthly,pacedLimit:purpose==="cognition"?pacedLimit(now):limits.daily,stopped:stop?.reason??null};
}
export async function memoryBudgetSnapshot(env:BudgetEnv,now=new Date()){
 const limits=memoryLimits(env);
 return {...await budgetSnapshot(env.DB,now,"memory",limits??{daily:0,monthly:0}),enabled:env.API_BUDGET_ENABLED==="true"&&limits!==null};
}
function memoryRetry(now:Date,monthly:number,reserve:number,limits:Limits,stopped:string|null){
 if(stopped)return new BudgetBlocked("API safety stop",new Date(now.getTime()+3600000).toISOString(),"stopped");
 if(reserve>limits.daily)return new BudgetBlocked("Memory review reservation exceeds daily cap");
 if(monthly+reserve>limits.monthly){
  const nextMonth=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1));
  return new BudgetBlocked("Monthly memory allowance exhausted",nextMonth.toISOString(),"exhausted");
 }
 const nextDay=new Date(now);nextDay.setUTCHours(24,0,0,0);
 return new BudgetBlocked("Daily memory allowance exhausted",nextDay.toISOString(),"exhausted");
}
export async function budgetFetch(env:BudgetEnv,purpose:BudgetPurpose,url:string,init:RequestInit,now=new Date(),onDispatch?:()=>void):Promise<Response>{
 const planner=purpose==="planner";
 if(env.API_BUDGET_ENABLED!=="true"){
  if(planner)throw new PlannerUnavailable("Planner requires budget enforcement");
  return fetch(url,init);
 }
 const limits=planner?PLANNER_LIMITS:purpose==="memory"?memoryLimits(env):{daily:DAILY_LIMIT,monthly:MONTHLY_LIMIT};
 if(!limits)throw new BudgetBlocked("Separate memory allowance not configured");
 if(typeof init.body!=="string")throw new BudgetBlocked("Request must have a bounded text body");
 const {model,price,reserve}=planner?plannerQuote(init.body):quote(init.body);
 const day=now.toISOString().slice(0,10),month=day.slice(0,7),id=crypto.randomUUID();
 // Single conditional write serializes concurrent claims in D1, within each purpose.
 const reserveClaim=(dailyExpr:string,monthlyExpr:string)=>env.DB.prepare(`INSERT INTO api_budget_calls(id,day,month,purpose,model,reserved,charged,status)
 SELECT ?,?,?,?,?,?,?,'reserved' WHERE NOT EXISTS(SELECT 1 FROM api_budget_stop)
 ${planner?"AND NOT EXISTS(SELECT 1 FROM api_budget_totals WHERE period=? AND purpose='planner') AND (SELECT count(*) FROM sqlite_schema WHERE type='trigger' AND name IN ('api_budget_accumulate','api_budget_reconcile','api_budget_subtract'))=3":""}
 AND ${dailyExpr}+?<=?
 AND ${monthlyExpr}+?<=? RETURNING id`)
 .bind(id,day,month,purpose,model,reserve,reserve,...(planner?[day]:[]),day,purpose,reserve,purpose==="cognition"?pacedLimit(now):limits.daily,month,purpose,reserve,limits.monthly).first<{id:string}>();
 const claimRollup=()=>reserveClaim("COALESCE((SELECT charged FROM api_budget_totals WHERE period=? AND purpose=?),0)","COALESCE((SELECT charged FROM api_budget_totals WHERE period=? AND purpose=?),0)");
 const claimed=planner?await claimRollup().catch(()=>{throw new PlannerUnavailable("Planner ledger unavailable");}):await withBudgetRollup(
  claimRollup,
  ()=>reserveClaim("(SELECT COALESCE(SUM(charged),0) FROM api_budget_calls WHERE day=? AND purpose=?)","(SELECT COALESCE(SUM(charged),0) FROM api_budget_calls WHERE month=? AND purpose=?)")
 );
 if(claimed?.id!==id){
  if(planner)throw new PlannerUnavailable("Planner daily call or spend cap, monthly cap, or safety stop");
  const snapshot=await budgetSnapshot(env.DB,now,purpose,limits);
  throw purpose==="memory"
    ?memoryRetry(now,snapshot.monthlyMicropounds,reserve,limits,snapshot.stopped)
    :budgetRetry(now,snapshot.dailyMicropounds,snapshot.monthlyMicropounds,reserve,snapshot.stopped);
 }
 // Unknown charges, transport failures and crashes retain the full reservation.
 onDispatch?.();
 const response=await fetch(url,init);
 if(response.ok){
  const data=await response.clone().json().catch(()=>null) as {usage?:{input_tokens?:number;output_tokens?:number;prompt_tokens?:number;completion_tokens?:number}}|null;
  const input=data?.usage?.input_tokens??data?.usage?.prompt_tokens,output=data?.usage?.output_tokens??data?.usage?.completion_tokens;
  if(typeof input==="number"&&typeof output==="number"&&Number.isSafeInteger(input)&&Number.isSafeInteger(output)&&input>=0&&output>=0){
   const actual=micros(input,output,price);
   if(actual>reserve)await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO api_budget_stop(id,reason) VALUES(1,?)").bind("Provider usage exceeded reservation"),
    env.DB.prepare("UPDATE api_budget_calls SET charged=?,status='overrun',input_tokens=?,output_tokens=? WHERE id=?").bind(actual,input,output,id)
   ]);
   else await env.DB.prepare("UPDATE api_budget_calls SET charged=?,status='settled',input_tokens=?,output_tokens=? WHERE id=?").bind(actual,input,output,id).run();
  }
 }
 return response;
}
