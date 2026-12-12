import type {Decision,DecisionTool} from "../decision-schema";
import {chainActions,decodeSequenceStep,integratedActions} from "./action-sequence";
import {DecisionFailure,decisionStage} from "./decision-failure";

export const queueDecisionName="decide_turn";
export const queueDecisionGuidance="\nChoose now and optionally 0–2 follow-ups that need no new information. Stop after a meal, purchase, sale or any single-step action. Later targets are known IDs (fruit or flower kind, direction for wildflower seed, well_001 for can); use seed only for plant_seed. Failure stops the queue.";

type NativeAction={
  name:string;
  description?:string;
  parameters:{properties:Record<string,unknown>;required:string[]};
};
const obj=(properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});

export function integratedQueueTool(choices:readonly NativeAction[]){
  return {type:"function",name:queueDecisionName,strict:true,parameters:obj({
    now:{anyOf:choices.map(({name,description,parameters})=>({
      ...obj({action:{type:"string",enum:[name]},...parameters.properties}),
      ...(name==="write_code_draft"&&description?{description}:{}),
    }))},
    next:{type:"array",maxItems:2,items:obj({
      action:{type:"string",enum:integratedActions},target:{type:"string"},seed:{type:["string","null"]},
    })},
  })};
}

/** Convert the wrapper back to the existing native decision path, to preserve
 * all thought, visitor, goal and tool-argument validation and redaction. */
export function unpackQueueDecision(raw:string|undefined,choices:readonly NativeAction[]){
  const parsed=decisionStage("tool_arguments_invalid",()=>JSON.parse(raw??"{}")) as {now?:Record<string,unknown>;next?:unknown}|null;
  const now=parsed?.now;
  const selected=choices.find(choice=>choice.name===now?.action);
  if(!selected||!now||typeof now!=="object"||Array.isArray(now))
    throw new DecisionFailure("plan_first_step_unavailable","Choose an offered first action");
  if(!Array.isArray(parsed?.next)||parsed.next.length>2)
    throw new DecisionFailure("plan_length_invalid","Queue needs one immediate action and up to two follow-ups");
  const {action,...args}=now;
  const {properties,required}=selected.parameters;
  if(required.some(key=>!Object.hasOwn(args,key))||Object.keys(args).some(key=>!Object.hasOwn(properties,key)))
    throw new DecisionFailure("plan_step_invalid","Use the offered first-action arguments");
  for(const [key,property] of Object.entries(properties)){
    const values=(property as {enum?:unknown[]}).enum;
    if(values&&!values.includes(args[key]))
      throw new DecisionFailure("plan_first_step_unavailable","Choose an offered first-action target");
  }
  return {call:{name:action as string,arguments:JSON.stringify(args)},next:parsed.next as unknown[]};
}

export function integratedQueueTail(decision:Decision,next:unknown[]):DecisionTool[]{
  if(!next.length)return [];
  const plan=[decision.toolCall,...next.map(step=>decodeSequenceStep(step,decision.goal,integratedActions))];
  if(plan.slice(0,-1).some(tool=>!tool||!chainActions.has(tool.name)))
    throw new DecisionFailure("plan_step_invalid","An action that needs a fresh decision must end the queue");
  return plan.slice(1) as DecisionTool[];
}
