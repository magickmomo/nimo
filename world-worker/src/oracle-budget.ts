// Oracle reservations are separate from the cognition and memory ledgers.
// Reserve 3p: one $0.01 search, at most a 128k search context at Luna's
// long-context price, 1,300 output tokens, and the project's FX/tax buffer.
// Pricing/reference: https://developers.openai.com/api/docs/pricing
// Keep failed/unknown attempts reserved: the provider might already have billed.
export const ORACLE_RESERVATION=30_000;
export type OracleBudgetEnv={DB:D1Database;ORACLE_DAILY_LIMIT_MICROPOUNDS?:string};
export function oracleLimit(env:OracleBudgetEnv){
 const raw=env.ORACLE_DAILY_LIMIT_MICROPOUNDS;
 const limit=raw&&/^\d+$/.test(raw)?Number(raw):0;
 return Number.isSafeInteger(limit)?limit:0;
}
export async function oracleBudgetAvailable(env:OracleBudgetEnv,now:Date){
 const limit=oracleLimit(env);
 if(limit<ORACLE_RESERVATION)return false;
 const entry=await env.DB.prepare(`SELECT COALESCE(SUM(budget_reserved),0) AS reserved,
  EXISTS(SELECT 1 FROM api_budget_stop WHERE id=1) AS stopped
  FROM oracle_queries WHERE budget_day=? AND budget_day IS NOT NULL`)
  .bind(now.toISOString().slice(0,10)).first<{reserved:number;stopped:number}>();
 return !entry?.stopped&&(entry?.reserved??0)+ORACLE_RESERVATION<=limit;
}
export async function reserveOracleSubmission(env:OracleBudgetEnv,id:number,now:Date){
 const day=now.toISOString().slice(0,10);
 // Atomic: another cron cannot reserve the same request or spend the same balance.
 // An ambiguous transport error never starts a replacement billable call.
 return env.DB.prepare(`UPDATE oracle_queries
  SET status='researching',started_at=?,attempts=1,error=NULL,budget_day=?,budget_reserved=?
  WHERE id=? AND response_id IS NULL AND status='pending' AND attempts=0
   AND NOT EXISTS(SELECT 1 FROM api_budget_stop WHERE id=1)
   AND (SELECT COALESCE(SUM(budget_reserved),0) FROM oracle_queries
        WHERE budget_day=? AND budget_day IS NOT NULL)+?<=?
  RETURNING id`).bind(now.toISOString(),day,ORACLE_RESERVATION,id,day,ORACLE_RESERVATION,oracleLimit(env)).first<{id:number}>();
}


// Reconcile only authoritative completed usage; retain the reservation when
// usage is absent. Price at the higher token tier and always allow for one
// search, even for purely in-game answers. Never draw on cognition's ledger.
export async function settleOracleSubmission(db:D1Database,id:number,result:unknown){
 const {usage}=result as {usage?:{input_tokens?:number;output_tokens?:number}};
 const input=usage?.input_tokens,output=usage?.output_tokens;
 if(typeof input!=="number"||typeof output!=="number"||
    !Number.isSafeInteger(input)||!Number.isSafeInteger(output)||input<0||output<0)return;
 const cost=Math.ceil(1.25*(10_000+input*0.1+output*0.375));
 await db.prepare("UPDATE oracle_queries SET budget_reserved=? WHERE id=? AND budget_day IS NOT NULL")
   .bind(cost,id).run();
}
