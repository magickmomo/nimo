import type {IntentionProgress} from "../intention-progress";
import {DecisionFailure} from "./decision-failure";

export type GoalAssessment={dependsOnAction?:boolean;status:"met"|"unmet"|"uncertain";nextEvidence:string|null;evidenceIds:number[]};
export type CompletionReceipt={action:string;outcome:"verified"|"failed"|"pending";eventId:number|null;basisEvidenceIds?:number[];requiresOutcome?:boolean};
export type GoalReviewState={criteria:string|null;reviewedAt:number;lastAssessment:GoalAssessment|null;completionReceipt?:CompletionReceipt};
export type GoalReviewReply={criteria:string|null;assessment:GoalAssessment|null;deferCompletion?:boolean;completionBasisIds?:number[];dropped?:"invalid_review"|"completion_unconfirmed"|"implicit_goal_change"};

const obj=(properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
export const goalReviewFields={
  doneWhen:{type:["string","null"]},
  goalAssessment:{anyOf:[{type:"null"},obj({
    status:{type:"string",enum:["met","unmet","uncertain"]},
    dependsOnAction:{type:"boolean"},
    nextEvidence:{type:["string","null"]},
    evidenceIds:{type:"array",items:{type:"integer"},maxItems:3},
  })]},
};

export function goalReviewTrigger(goal:string|null,state:GoalReviewState|undefined,progress:IntentionProgress|null,tick:number){
  if(!goal)return null;
  if(!state?.criteria)return "define_criteria";
  if(state.completionReceipt)return "review_committed_action";
  const attempts=progress?.attempts.filter(a=>a.intentionSince===progress.since&&a.tick>state.reviewedAt)??[];
  if(attempts.some(a=>a.status==="observed"&&a.eventId!==null&&
    (a.effect?.kind!=="position"||a.effect.destination==="first_visit")))return "new_verified_outcome";
  if(attempts.length>=3||tick-state.reviewedAt>=3)return "three_attempts_since_review";
  return null;
}

export function validateGoalReview(args:Record<string,unknown>,before:string|null,after:string|null,trigger:string|null,existing:GoalReviewState|undefined,verified:ReadonlySet<number>):GoalReviewReply {
  const invalid=()=>{throw new DecisionFailure("intention_update_invalid","Invalid goal completion assessment");};
  const text=(v:unknown)=>typeof v==="string"&&v.trim()&&v.trim().length<=160?v.trim():null;
  const criteria=text(args.doneWhen);
  if(args.doneWhen!==null&&!criteria)invalid();
  if(((after&&before!==after)||(before&&!existing?.criteria))&&!criteria)invalid();
  if(before===after&&existing?.criteria&&criteria&&criteria!==existing.criteria)invalid();
  const a=args.goalAssessment as GoalAssessment|null;
  if(a===null){if(trigger)invalid();return {criteria,assessment:null};}
  if(!before||!a||!["met","unmet","uncertain"].includes(a.status)||!Array.isArray(a.evidenceIds)||a.evidenceIds.length>3||
    new Set(a.evidenceIds).size!==a.evidenceIds.length||!a.evidenceIds.every(id=>verified.has(id)))invalid();
  if(a.dependsOnAction!==undefined&&typeof a.dependsOnAction!=="boolean")invalid();
  if(a.status==="met"&&(a.evidenceIds.length===0||a.nextEvidence!==null))invalid();
  if(a.status!=="met"&&!text(a.nextEvidence))invalid();
  return {criteria,assessment:a};
}


// The action has already passed its own validation. Review errors can veto a
// goal transition, but never an otherwise legal action.
export function resolveGoalReview(args:Record<string,unknown>,before:string|null,after:string|null,trigger:string|null,
  existing:GoalReviewState|undefined,verified:ReadonlySet<number>,operation:string|undefined,toolName?:string,successfulEvidence:ReadonlySet<number>=verified) {
  try {
    const review=validateGoalReview(args,before,after,trigger,existing,verified);
    const met=review.assessment?.status==="met";
    if((met&&(!existing?.criteria||!review.assessment?.evidenceIds.every(id=>successfulEvidence.has(id))))||(operation==="complete"&&!met)){
      const criteria=before===after?review.criteria:null;
      return {goal:before,review:{criteria,assessment:null,dropped:"completion_unconfirmed"} satisfies GoalReviewReply,keepUpdate:false};
    }
    // Old saved receipts inferred dependency from tool presence alone. Only a
    // fresh, explicit judgement can separate a completed aim from the next act.
    const dependency=review.assessment?.dependsOnAction;
    if((met&&(dependency===true||dependency===undefined&&toolName))||
      (!met&&dependency&&toolName&&before===after&&existing?.criteria)){
      if(!toolName)return {goal:before,review:{criteria:null,assessment:null,dropped:"completion_unconfirmed"} satisfies GoalReviewReply,keepUpdate:false};
      return {goal:before,review:{criteria:null,assessment:null,deferCompletion:true,completionBasisIds:review.assessment!.evidenceIds} satisfies GoalReviewReply,keepUpdate:false};
    }
    if(met&&existing?.completionReceipt){
      const receipt=existing.completionReceipt;
      const ids=review.assessment!.evidenceIds;
      // Old versions attached unrelated actions even when all the evidence
      // was already present. Only override a successful legacy receipt.
      const verifiedReceipt=receipt.outcome==="verified"&&receipt.eventId!==null;
      const legacyOverride=dependency===false&&!receipt.requiresOutcome;
      const independent=(operation==="complete"||dependency===false)&&ids.some(id=>
        !receipt.basisEvidenceIds?.includes(id)&&(!receipt.requiresOutcome||id>(receipt.eventId??Infinity)));
      if(!verifiedReceipt||(!legacyOverride&&!ids.includes(receipt.eventId!)&&!independent))
        return {goal:before,review:{criteria:null,assessment:null,dropped:"completion_unconfirmed"} satisfies GoalReviewReply,keepUpdate:false};
    }
    if(before&&before!==after&&!met&&operation!=="revise"&&operation!=="abandon"){
      return {goal:before,review:{criteria:null,assessment:null,dropped:"implicit_goal_change"} satisfies GoalReviewReply,keepUpdate:false};
    }
    return {goal:met&&before===after?null:after,review,keepUpdate:true};
  }catch(error){
    if(!(error instanceof DecisionFailure))throw error;
    return {goal:before,review:{criteria:null,assessment:null,dropped:"invalid_review"} satisfies GoalReviewReply,keepUpdate:false};
  }
}


/** A failed or merely scheduled action never supplies completion evidence. */
export function completionReceiptAfter(previous:CompletionReceipt|undefined,requested:boolean,action:string|undefined,
  failed:boolean,verifiedEventId:number|null,basisEvidenceIds?:number[]):CompletionReceipt|undefined {
  if(!action||(!requested&&(!previous||previous.outcome==="verified"||previous.action!==action)))return previous;
  return {action,outcome:failed?"failed":verifiedEventId!==null?"verified":"pending",
    eventId:failed?null:verifiedEventId,...(requested||previous?.requiresOutcome?{requiresOutcome:true}:{}),...((requested?basisEvidenceIds:previous?.basisEvidenceIds)!==undefined?
      {basisEvidenceIds:requested?basisEvidenceIds:previous?.basisEvidenceIds}:{})};
}


// A missing, invalid or elapsed cutoff fails closed. The existing pilot
// switch is an additional shutoff, not an independent route to activation.
export function goalReviewPilotActive(stablePilot:boolean,until:string|undefined,now:Date) {
  return stablePilot&&now.getTime()<Date.parse(until??"");
}
