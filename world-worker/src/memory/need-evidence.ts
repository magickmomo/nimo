import {describePercentageChange,readMealObservation} from "./measured-outcome";

/** Engine-owned facts, never copied from a model's summary. Subjects should
 * match the IDs the world exposes as carried or known options. */
export type NeedEffect = {
  subjectId:string; metric:string; before:number; after:number; censored:boolean;
};
export type NeedEvidence = NeedEffect & {eventId:number};
export type UrgentNeed = {
  metric:string; improve:"increase"|"decrease";
  carried:readonly string[]; known:readonly string[];
};
export const CRITICAL_FULLNESS=0.15;
export const isCriticalFullness=(value:number)=>Number.isFinite(value)&&value<=CRITICAL_FULLNESS;

const id=(v:unknown):v is string=>typeof v==="string"&&/^[a-z][a-z0-9_:-]{0,63}$/.test(v);
const percent=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=100;

export function readNeedEvidence(raw?:string|null):NeedEvidence[]{
  if(!raw)return [];
  let rows:unknown;
  try { rows=JSON.parse(raw); } catch { return []; }
  if(!Array.isArray(rows))return [];
  return rows.flatMap((row:{eventId:number; action:string; outcome:Record<string,unknown>}|null)=>{
    if(!row)return [];
    const {eventId,action,outcome}=row;
    if(!Number.isSafeInteger(eventId)||eventId<=0||!outcome||outcome.failed===true)return [];
    if(Array.isArray(outcome.needEffects)) {
      return outcome.needEffects.slice(0,8).flatMap((value:Partial<NeedEffect>|null)=>{
        if(!value||!id(value.subjectId)||!id(value.metric)||!percent(value.before)||!percent(value.after)
          ||typeof value.censored!=="boolean")return [];
        return [{eventId,subjectId:value.subjectId,metric:value.metric,before:value.before,
          after:value.after,censored:value.censored}];
      });
    }
    // Old saves already have raw meter readings; adapt their shape, not their wording.
    const meal=action==="EAT_OK"?readMealObservation(JSON.stringify(outcome)):undefined;
    return meal?[{eventId,subjectId:meal.item?"food:"+meal.item:"fruit:"+meal.fruit,metric:"fullness",
      before:meal.beforeFullness,after:meal.afterFullness,censored:meal.censored}]:[];
  });
}

export function describeNeedEvidence(effect:NeedEvidence):string {
  const [kind,...rest]=effect.subjectId.split(":");
  const subject=(rest.length?rest.join(":"):kind).replace(/[_-]/g," ");
  const metric=effect.metric[0].toUpperCase()+effect.metric.slice(1).replace(/[_-]/g," ");
  return (kind==="fruit"&&rest.length?`Ate ${subject} fruit.`:`Observed effect of ${subject}.`) +
    " "+describePercentageChange({...effect,metric});
}
