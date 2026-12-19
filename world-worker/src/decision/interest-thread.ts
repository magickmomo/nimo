import type {EventRow} from "../journal/events";

const signals=["SKETCH_FINISHED","FLOWER_SEED_PLANTED","SELL_ITEM_OK","TERMINAL_DRAFT_SAVED","INSPECT_OK"] as const;
type Signal=typeof signals[number];
const observations:Record<Signal,string>={
  SKETCH_FINISHED:"A drawing was finished.",
  FLOWER_SEED_PLANTED:"A wildflower seed was planted.",
  SELL_ITEM_OK:"A sale freed bag space.",
  TERMINAL_DRAFT_SAVED:"A private draft was saved.",
  INSPECT_OK:"An object was inspected.",
};
export type InterestThread={
  topic:string;question:string;revisitOn:Signal;sourceEventId:number;
  cursor:number;updatedTick:number;parked?:true;linkedGoal?:string;
};
export type InterestEdit=
 | {operation:"save";topic:string;question:string;revisitOn:Signal;sourceEventId:number;cursor:number}
 | {operation:"resume"|"park"|"pass";cursor:number};
export const interestThreadField={anyOf:[{type:"null"},{type:"object",additionalProperties:false,
  required:["operation","sourceEventId","topic","question","revisitOn"],properties:{
    operation:{type:"string",enum:["save","resume","park"]},sourceEventId:{type:["integer","null"]},
    topic:{type:["string","null"]},question:{type:["string","null"]},
    revisitOn:{anyOf:[{type:"null"},{type:"string",enum:signals}]},
  }}]};
export const interestThreadGuidance="If interestChoice is offered, you may save one interest from an offered observation and name a concrete open question plus the event that would make it worth revisiting. When a saved interest is offered again, you may resume with a bounded goal that develops it, or park it. Another identical result is not progress. Set interestThread=null on other turns or if you do not want to use it.";

export function interestOpportunity(thread:InterestThread|undefined,history:readonly EventRow[],tick:number){
  if(!thread||thread.parked||tick-thread.updatedTick<2)return;
  const event=history.slice(0,32).find(e=>e.id>thread.cursor&&e.kind==="tool"&&
    e.action===thread.revisitOn&&(e.action!=="INSPECT_OK"||!/unchanged/i.test(e.content)));
  if(event)return {eventId:event.id,observation:observations[thread.revisitOn]};
}
export function interestEdit(raw:unknown,thread:InterestThread|undefined,opening:{eventId:number}|undefined,
  evidence:readonly {eventId:number}[],cursor:number,canResume:boolean):InterestEdit|undefined{
  const {operation,sourceEventId,topic,question,revisitOn}=raw&&typeof raw==="object"?raw as Record<string,unknown>:{};
  if(operation==="save"&&(!thread||thread.parked)&&typeof sourceEventId==="number"&&
    evidence.some(x=>x.eventId===sourceEventId)&&typeof topic==="string"&&typeof question==="string"&&
    typeof revisitOn==="string"&&(signals as readonly string[]).includes(revisitOn)&&
    topic.trim().length>0&&topic.trim().length<=60&&question.trim().length>0&&question.trim().length<=160)
    return {operation:"save",sourceEventId,topic:topic.trim(),question:question.trim(),revisitOn:revisitOn as Signal,cursor};
  if(thread&&opening&&sourceEventId===opening.eventId&&(operation==="park"||operation==="resume"&&canResume))
    return {operation,cursor};
  if(thread&&opening)return {operation:"pass",cursor};
}
export function settleInterest(
  current:InterestThread|undefined,edit:InterestEdit|undefined,tick:number,
  goal:string|null,bounded:boolean,ended:{status:string;goal:string}|undefined,latestEventId:number,proposedGoal?:string|null,
){
  let thread=current;
  let outcome:"saved"|"resumed"|"parked"|"completed"|"stalled"|"resumed_completed"|undefined;
  if(thread?.linkedGoal&&ended&&ended.goal===thread.linkedGoal){
    const {linkedGoal:_goal,...rest}=thread;
    thread={...rest,cursor:Math.max(rest.cursor,latestEventId),updatedTick:tick,
      ...(ended.status!=="completed"?{parked:true as const}:{})};
    outcome=ended.status==="completed"?"completed":"stalled";
  }else if(thread?.linkedGoal&&goal!==thread.linkedGoal){
    const {linkedGoal:_goal,...rest}=thread;
    thread={...rest,cursor:Math.max(rest.cursor,latestEventId),updatedTick:tick,parked:true};
    outcome="parked";
  }
  if(edit?.operation==="save"){
    const {operation:_,...next}=edit;
    thread={...next,updatedTick:tick};
    outcome="saved";
  }else if(thread&&edit?.operation==="park"){
    thread={...thread,cursor:edit.cursor,updatedTick:tick,parked:true};outcome="parked";
  }else if(thread&&edit?.operation==="pass"){
    thread={...thread,cursor:Math.max(thread.cursor,edit.cursor)};
  }else if(thread&&edit?.operation==="resume"&&ended?.status==="completed"&&proposedGoal===ended.goal){
    thread={...thread,cursor:Math.max(edit.cursor,latestEventId),updatedTick:tick};outcome="resumed_completed";
  }else if(thread&&edit?.operation==="resume"&&goal&&bounded){
    thread={...thread,cursor:edit.cursor,updatedTick:tick,linkedGoal:goal};outcome="resumed";
  }
  return {thread,outcome};
}
