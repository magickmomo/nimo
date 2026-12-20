import {decisionResponseFormat,type ActionMenu} from "../action-menu";
import {integratedQueueTool,type NativeAction} from "./integrated-queue";
import {DecisionFailure,decisionStage,firstStepDiagnostic} from "./decision-failure";

const object=(properties:Record<string,unknown>)=>({
  type:"object",properties,required:Object.keys(properties),additionalProperties:false,
});

// The catalogue describes capabilities. The current menu still validates every argument.
export function stableQueueTool(menu:ActionMenu,mental:NativeAction[],_fixedTravelSchema=false,restrictToCurrentMenu=false){
  type Variant={properties?:Record<string,{type:string;enum?:string[]}>};
  const variants=(catalogue:boolean)=>decisionResponseFormat({...menu,restAtNook:!menu.restDisabled&&(catalogue||menu.restAtNook)},false,catalogue)
    .json_schema.schema.properties.toolCall as {anyOf:Variant[]};
  const offered=new Map(variants(false).anyOf.map(
    ({properties})=>[properties?.name?.enum?.[0],properties]));
  const liveActions=new Set(["travel_to_object","eat_fruit","eat_item","sell_item","pick_flowers"]);
  const choices=variants(!restrictToCurrentMenu).anyOf.flatMap(({properties})=>{
    const action=properties?.name?.enum?.[0];
    if(!properties||!action||liveActions.has(action)||
      (restrictToCurrentMenu&&!menu.tools.includes(action)))return [];
    const {name,...args}=properties;
    const fields:Record<string,unknown>={action:name};
    for(const [key,field] of Object.entries(args)){
      // Only the recovery call uses changing IDs; steady-state cache remains fixed.
      const liveEnum=key!=="status"&&key!=="changeType";
      const current=restrictToCurrentMenu?offered.get(action)?.[key]:undefined;
      fields[key]=current?.enum?.length?current:(!restrictToCurrentMenu&&action==="plant_seed"&&key==="seed")?{type:["string","null"],description:"Held seed packet ID, or null when no seeds are held."}:field.enum&&liveEnum?{type:field.type}:field;
    }
    return [object(fields)];
  });
  const tool=integratedQueueTool(mental);
  const physical=(variants:unknown[])=>object({choice:{anyOf:variants},goal:{type:["string","null"]},
    intentDisposition:{type:"string",enum:["keep","complete","abandon"]}});
  const now=tool.parameters.properties.now as {anyOf:unknown[]};
  if(choices.length)now.anyOf.unshift(physical(choices));
  // These actions are frequently selected against stale goal text. Their
  // first-step schema must never list unavailable actions or unconstrained IDs.
  // Keep dynamic variants last; the cacheable prose and other variants stay stable.
  const live=Array.from(liveActions).flatMap(action=>{
    const fields=offered.get(action);
    if(!menu.tools.includes(action)||!fields)return [];
    const {name,...args}=fields;
    if(Object.values(args).some(field=>field.enum?.length===0))return [];
    return [object({action:name,...args})];
  });
  if(live.length)now.anyOf.push(physical(live));
  return tool;
}

export function unpackStableChoice(raw:string|undefined){
  return decisionStage("tool_arguments_invalid",()=>{
    const parsed=JSON.parse(raw??"{}");
    if(!parsed?.now?.choice)return raw;
    const {choice,goal,intentDisposition}=parsed.now;
    if(typeof choice!=="object"||Array.isArray(choice)||typeof choice.action!=="string")
      throw new DecisionFailure("plan_step_invalid","Invalid physical action",firstStepDiagnostic("choice_invalid",undefined));
    return JSON.stringify({...parsed,now:{...choice,goal,intentDisposition}});
  });
}
