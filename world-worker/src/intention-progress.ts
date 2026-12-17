import {explorationSignal,type ObservableEffect} from "./turn/observable-effects";
import type {ExperienceEvent} from "./memory";
import {eligibleEvent} from "./memory";
import {DecisionFailure} from "./decision/decision-failure";

type Status = "failed"|"unchanged"|"observed"|"pending"|"unverified";
type Attempt = {tick:number;action:string;status:Status;eventId:number|null;outcome:string|null;intentionSince:number|null;effect?:ObservableEffect};
export type IntentionUpdate = {
  operation:"set"|"revise"|"abandon"|"complete";
  goal:string|null;
  reason:string;
  evidenceEventIds:number[];
};
type Transition = IntentionUpdate & {tick:number};
export type IntentionProgress = {since:number|null;attempts:Attempt[];lastTransition:Transition|null;familiarExplorationAttempts?:number};

export const intentionFields = (currentGoal:string|null, verifiedIds:ReadonlySet<number>, idsInContext=false) => ({
  operation:{type:"string",enum:currentGoal ? (idsInContext||verifiedIds.size?["revise","abandon","complete"]:["revise","abandon"]) : ["set"]},
  goal:{type:currentGoal?["string","null"]:"string",description:"New aim (1–180 characters); null for abandon or complete."},
  reason:{type:"string",description:"Brief reason, 1–180 characters."},
  evidenceEventIds:{type:"array",maxItems:idsInContext?4:Math.min(4,verifiedIds.size),
    items:{type:"integer",...(!idsInContext&&verifiedIds.size?{enum:[...verifiedIds]}:{})},
    description:idsInContext?"Use only distinct IDs in citableEvidence.intention. Complete requires at least one.":"Distinct IDs; complete requires one or more. Otherwise [] is valid."},
});

export function validateIntention(args:Record<string,unknown>, currentGoal:string|null, verifiedIds:ReadonlySet<number>):IntentionUpdate {
  const {operation,goal,reason,evidenceEventIds}=args;
  if(Object.keys(args).length!==4 || typeof reason!=="string" || !reason.trim() || reason.trim().length>180 ||
    (operation!=="set"&&operation!=="revise"&&operation!=="abandon"&&operation!=="complete")){
    throw new DecisionFailure("intention_update_invalid_fields","Invalid intention update fields or reason");
  }
  const next=typeof goal==="string" ? goal.trim() : goal;
  if(operation==="set"||operation==="revise"){
    if(typeof next!=="string"||!next||next.length>180||next===currentGoal||
      (operation==="set" ? Boolean(currentGoal) : !currentGoal))throw new DecisionFailure("intention_update_invalid_goal","Invalid next intention");
  } else if(!currentGoal||next!==null)throw new DecisionFailure("intention_update_invalid_goal","Closing an intention requires an active goal and a null replacement");
  if(!Array.isArray(evidenceEventIds)||evidenceEventIds.length>4||
    new Set(evidenceEventIds).size!==evidenceEventIds.length||
    !evidenceEventIds.every(id=>Number.isSafeInteger(id)&&verifiedIds.has(id))||
    (operation==="complete"&&evidenceEventIds.length===0))throw new DecisionFailure("intention_update_invalid_evidence","Intention evidence must cite verified request outcomes");
  return {operation,goal:next as string|null,reason:reason.trim(),evidenceEventIds};
}

export function progressAt(progress:IntentionProgress|undefined, goal:string|null, tick:number, history:ExperienceEvent[]):IntentionProgress {
  const prior=progress??{since:goal?tick:null,attempts:[],lastTransition:null};
  const attempts=prior.attempts.map(attempt=>{
    if(attempt.status!=="pending"||attempt.action!=="travel_to"||attempt.eventId===null)return attempt;
    const start=attempt.eventId;
    const arrival=history.filter(e=>e.id>start&&e.kind==="tool"&&["TRAVEL_START","TRAVEL_OK","TRAVEL_ERROR"].includes(e.action??"")).at(-1);
    if(arrival?.action!=="TRAVEL_OK"||!eligibleEvent({...arrival,action:arrival.action}))return attempt;
    return {...attempt,status:"observed" as const,eventId:arrival.id,outcome:arrival.content.slice(0,160)};
  });
  return {...prior,attempts};
}

export function progressView(goal:string|null, progress:IntentionProgress) {
  const attempts=progress.attempts.map(({intentionSince,...attempt})=>({
    ...attempt,forCurrentIntention:progress.since!==null&&progress.since===intentionSince,
  }));
  const progressSignals:Partial<Record<Status,number>>={};
  for(const attempt of attempts){
    if(attempt.forCurrentIntention)progressSignals[attempt.status]=(progressSignals[attempt.status]??0)+1;
  }
  const familiarExplorationAttempts=progress.familiarExplorationAttempts??0;
  const transition=progress.lastTransition;
  // The operation and citations are useful; the model's reason is not a verified fact.
  const lastTransition=transition?{tick:transition.tick,operation:transition.operation,goal:transition.goal,
    evidenceEventIds:transition.evidenceEventIds}:null;
  return {goal,since:progress.since,lastTransition,attempts,progressSignals,
    familiarExplorationAttempts,...(familiarExplorationAttempts>=6?{reviewSuggested:true}:{})};
}

// This is the model-facing view only. Keep individual attempts in state for
// proof, diagnosis and journey reconciliation, not as examples to complete.
export function aggregateProgressView(view:ReturnType<typeof progressView>) {
  const {attempts,...summary}=view;
  const counts=new Map<string,number>();
  for(const {action} of attempts)counts.set(action,(counts.get(action)??0)+1);
  return {...summary,recentAttempts:{count:attempts.length,byAction:Object.fromEntries(counts)}};
}

export function recordProgress(
  prior:IntentionProgress, before:string|null, after:string|null, tick:number,
  attempt:Omit<Attempt,"tick"|"intentionSince">|null, update:IntentionUpdate|undefined,
):IntentionProgress {
  const since=after ? (before===after ? prior.since : tick) : null;
  const attempts=attempt ? [...prior.attempts,{...attempt,tick,intentionSince:since}].slice(-5) : prior.attempts;
  const signal=explorationSignal(attempt?.effect);
  const previous=before===after&&since!==null ? prior.familiarExplorationAttempts??0 : 0;
  const familiarExplorationAttempts=since===null||signal==="new" ? 0 : previous+(signal==="familiar"?1:0);
  return {since,attempts,lastTransition:update?{...update,tick}:prior.lastTransition,familiarExplorationAttempts};
}
