// Integer micro-pounds; conservative 1.25 GBP per USD including tax/FX buffer.
// Price snapshot: https://developers.openai.com/api/docs/pricing (2026-12-03).
export type BudgetEnv={DB:D1Database;API_BUDGET_ENABLED?:string};
export const DAILY_LIMIT=250_000, MONTHLY_LIMIT=8_000_000;
const prices:Record<string,[number,number]>={"gpt-6-luna":[0.05,0.25],"gpt-4.1-mini":[0.4,1.6]};
export class BudgetBlocked extends Error { constructor(reason:string){super(reason);this.name="BudgetBlocked";} }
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
export async function budgetSnapshot(db:D1Database,now=new Date()){
 const day=now.toISOString().slice(0,10),month=day.slice(0,7);
 const row=await db.prepare("SELECT COALESCE(SUM(CASE WHEN day=? THEN charged ELSE 0 END),0) AS daily, COALESCE(SUM(charged),0) AS monthly FROM api_budget_calls WHERE month=?").bind(day,month).first<{daily:number;monthly:number}>();
 const stop=await db.prepare("SELECT reason FROM api_budget_stop WHERE id=1").first<{reason:string}>();
 return {day,month,dailyMicropounds:row?.daily??0,monthlyMicropounds:row?.monthly??0,dailyLimit:DAILY_LIMIT,monthlyLimit:MONTHLY_LIMIT,stopped:stop?.reason??null};
}
export async function budgetFetch(env:BudgetEnv,purpose:"cognition"|"memory",url:string,init:RequestInit,now=new Date()):Promise<Response>{
 if(env.API_BUDGET_ENABLED!=="true")return fetch(url,init);
 if(typeof init.body!=="string")throw new BudgetBlocked("Request must have a bounded text body");
 const {model,price,reserve}=quote(init.body);
 const day=now.toISOString().slice(0,10),month=day.slice(0,7),id=crypto.randomUUID();
 // Single conditional write serializes concurrent claims in D1.
 const claimed=await env.DB.prepare(`INSERT INTO api_budget_calls(id,day,month,purpose,model,reserved,charged,status)
 SELECT ?,?,?,?,?,?,?,'reserved' WHERE NOT EXISTS(SELECT 1 FROM api_budget_stop)
 AND (SELECT COALESCE(SUM(charged),0) FROM api_budget_calls WHERE day=?)+?<=?
 AND (SELECT COALESCE(SUM(charged),0) FROM api_budget_calls WHERE month=?)+?<=?`)
 .bind(id,day,month,purpose,model,reserve,reserve,day,reserve,DAILY_LIMIT,month,reserve,MONTHLY_LIMIT).run();
 if(claimed.meta.changes!==1)throw new BudgetBlocked("API allowance exhausted or stopped");
 // Unknown charges, transport failures and crashes retain the full reservation.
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
