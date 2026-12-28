import {londonHour} from "./sleep-schedule";
// Integer micro-pounds; conservative 1.25 GBP per USD including tax/FX buffer.
// Standard price snapshot: https://developers.openai.com/api/docs/models/gpt-6-luna (2026-12-10).
export const EMBER_MODEL="meta/muse-ember-1.1";
export type EmberAI={run(model:string,input:Record<string,unknown>,options?:{gateway:{id:string;collectLog:boolean;skipCache:boolean}}):Promise<unknown>};
export type BudgetEnv={
 AI?:EmberAI;
 EMBER_GATEWAY_ID?:string;
 DB:D1Database;
 API_BUDGET_ENABLED?:string;
 STABLE_TRAVEL_PILOT?:string;
 REPLAY_TRACE?:string;
 MEMORY_DAILY_LIMIT_MICROPOUNDS?:string;
 MEMORY_MONTHLY_LIMIT_MICROPOUNDS?:string;
};
type BudgetPurpose="cognition"|"memory";
type Limits={daily:number;monthly:number};
function memoryLimits(env:BudgetEnv):Limits|null{
 const parse=(value?:string)=>value&&/^\d+$/.test(value)?Number(value):NaN;
 const daily=parse(env.MEMORY_DAILY_LIMIT_MICROPOUNDS),monthly=parse(env.MEMORY_MONTHLY_LIMIT_MICROPOUNDS);
 return Number.isSafeInteger(daily)&&daily>0&&Number.isSafeInteger(monthly)&&monthly>=daily?{daily,monthly}:null;
}
export const DAILY_LIMIT=250_000, MONTHLY_LIMIT=8_000_000;
// Terra standard rates: https://developers.openai.com/api/docs/models/gpt-6.1-terra (2026-12-28).
const prices:Record<string,[number,number]>={"gpt-6-luna":[0.10,0.50],"gpt-4.1-mini":[0.4,1.6],"gpt-6.1-terra":[1,5],[EMBER_MODEL]:[0.07,0.35]};
export class BudgetBlocked extends Error {
 constructor(reason:string,public retryAt?:string,public status:"exhausted"|"paced"|"stopped"="stopped"){super(reason);this.name="BudgetBlocked";}
}
// Keep the opening allowance, then release the balance evenly until 22:00 UK time.
// UTC accounting boundaries remain unchanged.
const PILOT_INTERVAL=120_000;
export const nextPilotSlot=(now:Date)=>(Math.floor(now.getTime()/PILOT_INTERVAL)+1)*PILOT_INTERVAL;
export function pacedLimit(now:Date,pilot=false){
 const minute=Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",minute:"2-digit"}).format(now));
 const elapsed=(londonHour(now)-6)*60+minute;
 if(elapsed<0)return 0;
 if(pilot){
   // Leave enough for the first full prompt reservation. Release the rest
   // in 479 increments so the last awake slot can use the full allowance.
   const opening=8000;
   return Math.floor(opening+(DAILY_LIMIT-opening)*Math.min(479,Math.floor(elapsed/2))/479);
 }
 const opening=DAILY_LIMIT/16;
 return Math.floor(opening+(DAILY_LIMIT-opening)*Math.min(elapsed,960)/960);
}
export function budgetRetry(now:Date,daily:number,monthly:number,reserve:number,stopped:string|null,pilot=false){
 const nextDay=new Date(now);nextDay.setUTCHours(24,0,0,0);
 if(stopped)return new BudgetBlocked("API safety stop",new Date(now.getTime()+3600000).toISOString(),"stopped");
 if(monthly+reserve>MONTHLY_LIMIT){
  const nextMonth=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1));
  return new BudgetBlocked("Monthly API allowance exhausted",nextMonth.toISOString(),"exhausted");
 }
 if(daily+reserve>DAILY_LIMIT)return new BudgetBlocked("Daily API allowance exhausted",nextDay.toISOString(),"exhausted");
 // Find next minute with sufficient released allowance; do not spin the scheduler.
 let retry=new Date(Math.ceil((now.getTime()+1000)/60000)*60000);
 while(retry<nextDay&&pacedLimit(retry,pilot)<daily+reserve)retry=new Date(retry.getTime()+60000);
 return new BudgetBlocked("Waiting for paced API allowance",retry.toISOString(),"paced");
}
const micros=(input:number,output:number,price:[number,number])=>Math.ceil((input*price[0]+output*price[1])*1.25);
type CacheUsage = {
 cached_tokens?: number;
 cache_write_tokens?: number;
 cache_write_tokens_details?: {ttl_30m_tokens:number;ttl_12h_tokens:number};
};

// Standard rates per million tokens. Cache writes replace ordinary input.
export function cacheCharge(input:number,output:number,details:CacheUsage|undefined,price:[number,number],cachedRate:number){
 const writes=details?.cache_write_tokens??0;
 const long=details?.cache_write_tokens_details?.ttl_12h_tokens??0;
 const short=details?.cache_write_tokens_details?.ttl_30m_tokens??writes;
 if(![writes,long,short].every(n=>Number.isSafeInteger(n)&&n>=0)||long+short!==writes||writes>input)
   return micros(input,output,[price[0]*2.5,price[1]]);
 const cached=details?.cached_tokens??0;
 const reads=Number.isSafeInteger(cached)&&cached>=0&&cached<=input-writes?cached:0;
 const ordinary=input-writes-reads;
 return Math.ceil((ordinary*price[0]+reads*cachedRate+short*price[0]*1.25+long*price[0]*2.5+output*price[1])*1.25);
}

export function quote(body:string,purpose?:BudgetPurpose,hourlyPlanner=false){
 const payload=JSON.parse(body) as {model:string;max_output_tokens?:number;max_completion_tokens?:number;max_tokens?:number;tools?:{type?:string}[]};
 const price=prices[payload.model], max=payload.max_output_tokens??payload.max_completion_tokens??payload.max_tokens;
 // Only bounded inline canvas PNGs are permitted; base64 transport bytes are
 // not model text tokens. Independently reserve a conservative 4096 image
 // tokens per low-detail 240×180 image, in addition to text/framing/output.
 if(body.length>310000)throw new BudgetBlocked("Request exceeds transport bound");
 let images=0;
 const textBody=JSON.stringify(payload,(_key,value)=>{
  if(value&&typeof value==="object"&&(value.type==="input_image"||value.type==="image_url")){
   if(purpose!=="cognition"||value.type!=="input_image"||++images!==1||value.detail!=="low"||
     !["gpt-6-luna","gpt-4.1-mini"].includes(payload.model)||typeof value.image_url!=="string"||
     Object.keys(value).some(k=>!["type","image_url","detail"].includes(k)))throw new BudgetBlocked("Unsupported image input");
   const match=/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value.image_url);
   if(!match||match[1].length>240000)throw new BudgetBlocked("Unsupported image data");
   let header:string;
   try{header=atob(match[1].slice(0,32));}catch{throw new BudgetBlocked("Invalid image encoding");}
   if(header.slice(0,8)!=="\x89PNG\r\n\x1a\n"||header.slice(12,16)!=="IHDR"||
     header.slice(16,24)!=="\x00\x00\x00\xf0\x00\x00\x00\xb4")throw new BudgetBlocked("Unsupported image dimensions");
   return {type:"input_image",image_url:"[bounded canvas]",detail:"low"};
  }
  return value;
 });
 const bytes=new TextEncoder().encode(textBody).length;
 const hourly=hourlyPlanner&&purpose==="cognition"&&["gpt-6-luna",EMBER_MODEL].includes(payload.model)&&
   (payload as {text?:{format?:{name?:string}}}).text?.format?.name==="hourly_pursuit"&&!payload.tools?.length;
 const extendedEmberMemory=purpose==="memory"&&payload.model===EMBER_MODEL&&
   (payload as {response_format?:{json_schema?:{name?:string}}}).response_format?.json_schema?.name==="nimo_personal_memory_review"&&!payload.tools?.length;
 if(!price||(payload.model===EMBER_MODEL&&((purpose!=="memory"&&!hourly)||!!payload.tools?.length))||(payload.model==="gpt-6.1-terra"&&purpose!=="memory")||!Number.isSafeInteger(max)||!max||max<1||max>(hourly?6000:extendedEmberMemory?4000:2200)||bytes>65536||payload.tools?.some(t=>t.type!=="function"))
  throw new BudgetBlocked("Unsupported model, tool or request size");
 // Text-only requests: UTF-8 byte count plus generous provider framing allowance.
 const luna=purpose==="cognition"&&payload.model==="gpt-6-luna";
 const writeRate="prompt_cache_options" in payload ? 0.25 : 0.125;
 const terra=purpose==="memory"&&payload.model==="gpt-6.1-terra";
 const reserve=payload.model===EMBER_MODEL?emberCharge(bytes+4096,max):micros(bytes+4096+images*4096,max,luna?[writeRate,price[1]]:terra?[("prompt_cache_options" in payload?2.5:1.25),price[1]]:price);
 return {model:payload.model,price,reserve};
}
// Deploy the Worker before enabling ledger triggers, so every production
// reservation already verifies RETURNING rather than trigger-inflated metadata.
async function withBudgetRollup<T>(fast:()=>Promise<T>,legacy:()=>Promise<T>){
 try{return await fast();}
 catch(error){if(!/no such table:\s*api_budget_totals\b/i.test(String(error)))throw error;return legacy();}
}
export async function budgetSnapshot(db:D1Database,now=new Date(),purpose:BudgetPurpose="cognition",limits:Limits={daily:DAILY_LIMIT,monthly:MONTHLY_LIMIT},pilot=false){
 const day=now.toISOString().slice(0,10),month=day.slice(0,7);
 const row=await withBudgetRollup(
  ()=>db.prepare("SELECT COALESCE((SELECT charged FROM api_budget_totals WHERE period=? AND purpose=?),0) AS daily, COALESCE((SELECT charged FROM api_budget_totals WHERE period=? AND purpose=?),0) AS monthly").bind(day,purpose,month,purpose).first<{daily:number;monthly:number}>(),
  ()=>db.prepare("SELECT COALESCE(SUM(CASE WHEN day=? THEN charged ELSE 0 END),0) AS daily, COALESCE(SUM(charged),0) AS monthly FROM api_budget_calls WHERE month=? AND purpose=?").bind(day,month,purpose).first<{daily:number;monthly:number}>()
 );
 const stop=await db.prepare("SELECT reason FROM api_budget_stop WHERE id=1").first<{reason:string}>();
 return {day,month,dailyMicropounds:row?.daily??0,monthlyMicropounds:row?.monthly??0,dailyLimit:limits.daily,monthlyLimit:limits.monthly,pacedLimit:purpose==="memory"?limits.daily:pacedLimit(now,pilot),stopped:stop?.reason??null};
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
/** Shared transport: Cloudflare handles credentials for Ember; never send OpenAI's key. */
async function sendModel(env:BudgetEnv,model:string,url:string,init:RequestInit):Promise<Response>{
 if(model!==EMBER_MODEL)return fetch(url,init);
 if(!env.AI)throw new BudgetBlocked("Ember requires an AI binding");
 const {model:_model,...payload}=JSON.parse(String(init.body));
 // No provider retry or fallback. A timeout retains the reservation.
 const signal=init.signal;
 if(signal?.aborted)throw signal.reason;
 let abort: (()=>void)|undefined;
 try{
   const pending=env.AI.run(EMBER_MODEL,payload,{gateway:{id:env.EMBER_GATEWAY_ID||"default",collectLog:false,skipCache:true}});
   const result=signal?await Promise.race([pending,new Promise<never>((_,reject)=>{
     abort=()=>reject(signal.reason);signal.addEventListener("abort",abort,{once:true});
     if(signal.aborted)abort();
   })]):await pending;
   return result instanceof Response?result:Response.json(result);
 }finally{if(abort)signal?.removeEventListener("abort",abort);}
}
export function emberCharge(input:number,output:number,details?:CacheUsage){
 const cached=details?.cached_tokens??0;
 const reads=Number.isSafeInteger(cached)&&cached>=0&&cached<=input?cached:0;
 // 5% Unified Billing top-up fee included before the existing conservative FX/tax factor.
 return Math.ceil(((input-reads)*0.07+reads*0.002+output*0.35)*1.25*1.05);
}
export async function budgetFetch(env:BudgetEnv,purpose:BudgetPurpose,url:string,init:RequestInit,now=new Date(),hourlyPlanner=false):Promise<Response>{
 const requestedModel=typeof init.body==="string"?JSON.parse(init.body).model:undefined;
 if(requestedModel===EMBER_MODEL&&(!env.AI||env.API_BUDGET_ENABLED!=="true"))throw new BudgetBlocked("Ember requires the API budget and AI binding");
 if(hourlyPlanner&&env.API_BUDGET_ENABLED!=="true")throw new BudgetBlocked("Hourly planner requires cognition budget");
 if(env.API_BUDGET_ENABLED!=="true")return fetch(url,init);
 const limits=purpose==="memory"?memoryLimits(env):{daily:DAILY_LIMIT,monthly:MONTHLY_LIMIT};
 if(!limits)throw new BudgetBlocked("Separate memory allowance not configured");
 if(typeof init.body!=="string")throw new BudgetBlocked("Request must have a bounded text body");
 const {model,price,reserve}=quote(init.body,purpose,hourlyPlanner);
 const pilot=purpose==="cognition"&&model==="gpt-6-luna"&&env.STABLE_TRAVEL_PILOT==="true";
 const day=now.toISOString().slice(0,10),month=day.slice(0,7),id=crypto.randomUUID();
 // Single conditional write serializes concurrent claims in D1, within each purpose.
 const reserveClaim=(dailyExpr:string,monthlyExpr:string)=>env.DB.prepare(`INSERT INTO api_budget_calls(id,day,month,purpose,model,reserved,charged,status)
 SELECT ?,?,?,?,?,?,?,'reserved' WHERE NOT EXISTS(SELECT 1 FROM api_budget_stop)
 AND ${dailyExpr}+?<=?
 AND ${monthlyExpr}+?<=? RETURNING id`)
 .bind(id,day,month,purpose,model,reserve,reserve,day,purpose,reserve,purpose==="memory"?limits.daily:pacedLimit(now,pilot),month,purpose,reserve,limits.monthly).first<{id:string}>();
 const claimed=await withBudgetRollup(
  ()=>reserveClaim("COALESCE((SELECT charged FROM api_budget_totals WHERE period=? AND purpose=?),0)","COALESCE((SELECT charged FROM api_budget_totals WHERE period=? AND purpose=?),0)"),
  ()=>reserveClaim("(SELECT COALESCE(SUM(charged),0) FROM api_budget_calls WHERE day=? AND purpose=?)","(SELECT COALESCE(SUM(charged),0) FROM api_budget_calls WHERE month=? AND purpose=?)")
 );
 if(claimed?.id!==id){
  const snapshot=await budgetSnapshot(env.DB,now,purpose,limits,pilot);
  throw purpose==="memory"
    ?memoryRetry(now,snapshot.monthlyMicropounds,reserve,limits,snapshot.stopped)
    :budgetRetry(now,snapshot.dailyMicropounds,snapshot.monthlyMicropounds,reserve,snapshot.stopped,pilot);
 }
 if(pilot||env.REPLAY_TRACE==="true")console.log("NIMO_PILOT_RESERVATION",JSON.stringify({id,at:now.toISOString(),reserve}));
 // Unknown charges, transport failures and crashes retain the full reservation.
 const response=await sendModel(env,model,url,init);
 if(response.ok){
  const data=await response.clone().json().catch(()=>null) as {usage?:{input_tokens?:number;output_tokens?:number;prompt_tokens?:number;completion_tokens?:number;input_tokens_details?:CacheUsage;prompt_tokens_details?:CacheUsage}}|null;
  const input=data?.usage?.input_tokens??data?.usage?.prompt_tokens,output=data?.usage?.output_tokens??data?.usage?.completion_tokens;
  if(typeof input==="number"&&typeof output==="number"&&Number.isSafeInteger(input)&&Number.isSafeInteger(output)&&input>=0&&output>=0){
   const actual=purpose==="cognition"&&model==="gpt-6-luna"
     ? cacheCharge(input,output,data?.usage?.input_tokens_details??data?.usage?.prompt_tokens_details,price,0.01)
     : model===EMBER_MODEL?emberCharge(input,output,data?.usage?.input_tokens_details??data?.usage?.prompt_tokens_details)
     : purpose==="memory"&&model==="gpt-6.1-terra"
       ? cacheCharge(input,output,data?.usage?.input_tokens_details??data?.usage?.prompt_tokens_details,price,0.05)
       : micros(input,output,price);
   if(actual>reserve)await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO api_budget_stop(id,reason) VALUES(1,?)").bind("Provider usage exceeded reservation"),
    env.DB.prepare("UPDATE api_budget_calls SET charged=?,status='overrun',input_tokens=?,output_tokens=? WHERE id=?").bind(actual,input,output,id)
   ]);
   else await env.DB.prepare("UPDATE api_budget_calls SET charged=?,status='settled',input_tokens=?,output_tokens=? WHERE id=?").bind(actual,input,output,id).run();
   if(pilot||env.REPLAY_TRACE==="true")console.log("NIMO_PILOT_CHARGE",JSON.stringify({
     id,at:now.toISOString(),chargedMicropounds:actual,input,output,
     cached:data?.usage?.input_tokens_details?.cached_tokens??0,status:actual>reserve?"overrun":"settled",
   }));
  }
 }
 return response;
}
