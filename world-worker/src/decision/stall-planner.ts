import {budgetFetch,PlannerUnavailable,PLANNER_MODEL,PLANNER_OUTPUT_MAX,type BudgetEnv} from "../api-budget";
import {sequenceDecision,sequenceGuidance,sequenceTool,sequenceToolName} from "./action-sequence";
import {validateDecision} from "../decision-schema";
import type {ActionMenu} from "../action-menu";
import type {Capability} from "../capability-catalogue";
import type {WorldState} from "../world/read-world";

export function repeatedBlocker(state:WorldState,menu:ActionMenu){
  const [a,b]=state.intentionProgress?.attempts.slice(-2)??[];
  if(!a||!b||a.tick!==state.tickCount-1||b.tick!==state.tickCount||
    a.status!=="failed"||b.status!=="failed"||a.eventId===null||b.eventId===null||a.eventId===b.eventId||
    a.action!==b.action||!b.outcome||a.outcome!==b.outcome||!menu.tools.includes(b.action))return null;
  return {action:b.action,outcome:b.outcome,eventIds:[a.eventId,b.eventId]};
}

const pauseTool={type:"function",name:"no_plan",strict:true,parameters:{
  type:"object",properties:{reason:{type:"string"}},required:["reason"],additionalProperties:false,
}};
export async function tryStallPlanner(env:BudgetEnv&{OPENAI_API_KEY:string},args:{
  blocker:NonNullable<ReturnType<typeof repeatedBlocker>>;now:Date;state:WorldState;menu:ActionMenu;
  choices:{name:string}[];capabilities:Capability[];fullness:number;
  bag:{used:number;capacity:number;items:Record<string,number>};
  coins:number;onRequest:(p:unknown)=>void;onUsage:(p:Record<string,number>)=>void;
}){
  const {blocker,now,state,menu,choices,capabilities,fullness,bag,coins,onRequest,onUsage}=args;
  const planTool=sequenceTool(menu);
  if(!planTool)return null;
  const related=new Set([blocker.action,"sell_item","travel_to_object","fill_can","take_can","buy_item"]);
  const facts={
    goal:state.currentGoal?.slice(0,180)??null,blocker,fullness,bag,coins,
    availableNow:choices,
    reachableObjects:menu.travelObjectIds??[],
    nearbySale:menu.saleQuote?{item:menu.saleQuote.item,max:menu.saleQuote.max}:null,
    affordances:capabilities.filter(c=>related.has(c.action)).map(c=>[c.action,c.requirements]),
  };
  const payload={model:PLANNER_MODEL,service_tier:"default",reasoning:{effort:"low"},max_output_tokens:PLANNER_OUTPUT_MAX,
    input:"You are Nimo. A recent action failed twice. Choose a useful next step or a short plan that can make progress. Use current facts and actions; do not predict success or repeat the blocked first step unchanged. Travel to an object brings you alongside it. A sale with identical items asks how many before selling. If no useful plan fits these tools, use no_plan."+sequenceGuidance+"\n\n"+JSON.stringify(facts),
    tools:[planTool,pauseTool],tool_choice:"required",parallel_tool_calls:false};
  let res:Response;
  try{
    res=await budgetFetch(env,"planner","https://api.openai.com/v1/responses",{
      method:"POST",headers:{Authorization:`Bearer ${env.OPENAI_API_KEY}`,"Content-Type":"application/json"},
      body:JSON.stringify(payload),signal:AbortSignal.timeout(60_000),
    },now,()=>onRequest(payload));
  }catch(e){
    if(e instanceof PlannerUnavailable)return null; // No request sent; Luna gets this turn.
    throw e; // A dispatched request may cost money. Never retry with Luna in the same turn.
  }
  if(!res.ok)throw Error(`Stall planner returned HTTP ${res.status}`);
  const data=await res.json() as {output?:{type:string;name?:string;arguments?:string}[];usage?:{input_tokens?:number;output_tokens?:number}};
  if(data.usage)onUsage({input_tokens:data.usage.input_tokens??0,output_tokens:data.usage.output_tokens??0});
  const calls=data.output?.filter(o=>o.type==="function_call")??[];
  if(calls.length!==1)throw Error("Expected exactly one planner function call");
  const call=calls[0], result=JSON.parse(call.arguments??"{}");
  if(call.name===sequenceToolName)return sequenceDecision(result,menu,state.currentGoal);
  if(call.name==="no_plan"&&typeof result.reason==="string"){
    return validateDecision({action:"OBSERVE",monologue:result.reason.slice(0,180),activity:"Reconsidering a plan",
      goal:state.currentGoal,toolCall:null,identityUpdate:null,replyIntent:null,intentDisposition:"keep"},false);
  }
  throw Error("Unexpected planner tool");
}
