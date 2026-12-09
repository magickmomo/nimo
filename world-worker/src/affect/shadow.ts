import {initialAffect,updateAffect,type AffectState} from "./engine";
import {appraise,type ShadowObservation} from "./appraise";
export async function recordShadowAffect(db:D1Database,key:string,now:number,o:ShadowObservation){
  const prior=await db.prepare("SELECT state_json,source_key FROM affect_shadow ORDER BY id DESC LIMIT 1").first<{state_json:string;source_key:string}>();
  if(prior?.source_key===key)return;
  const previous=prior?JSON.parse(prior.state_json) as AffectState:initialAffect(now);
  const appraisal=appraise(o);
  const next=updateAffect(previous,Math.max(now,previous.updatedAt),appraisal?.scores);
  await db.prepare("INSERT OR IGNORE INTO affect_shadow(source_key,observed_at,action,state_json,appraisal_json) VALUES(?,?,?,?,?)")
    .bind(key,now,o.action,JSON.stringify(next),appraisal?JSON.stringify(appraisal):null).run();
  console.log("NIMO_AFFECT_SHADOW",JSON.stringify({key,action:o.action,at:now,affect:next.affect,appraisal}));
}
