import {decisionResponseFormat,type ActionMenu} from "../action-menu";
import {integratedQueueTool,type NativeAction} from "./integrated-queue";
import {DecisionFailure,decisionStage,firstStepDiagnostic} from "./decision-failure";

const object=(properties:Record<string,unknown>)=>({
  type:"object",properties,required:Object.keys(properties),additionalProperties:false,
});

// The catalogue describes capabilities. The current menu still validates every argument.
export function stableQueueTool(menu:ActionMenu,mental:NativeAction[],fixedTravelSchema=false,restrictToCurrentMenu=false){
  type Variant={properties?:Record<string,{type:string;enum?:string[]}>};
  const variants=(catalogue:boolean)=>decisionResponseFormat({...menu,restAtNook:!menu.restDisabled&&(catalogue||menu.restAtNook)},false,catalogue)
    .json_schema.schema.properties.toolCall as {anyOf:Variant[]};
  const offered=restrictToCurrentMenu?new Map(variants(false).anyOf.map(
    ({properties})=>[properties?.name?.enum?.[0],properties])):null;
  const choices=variants(!restrictToCurrentMenu).anyOf.flatMap(({properties})=>{
    const action=properties?.name?.enum?.[0];
    if(!properties||!action||action==="travel_to_object"||
      (restrictToCurrentMenu&&!menu.tools.includes(action)))return [];
    const {name,...args}=properties;
    const fields:Record<string,unknown>={action:name};
    for(const [key,field] of Object.entries(args)){
      // Only the recovery call uses changing IDs; steady-state cache remains fixed.
      const liveEnum=key!=="status"&&key!=="changeType";
      const current=offered?.get(action)?.[key];
      fields[key]=current?.enum?.length?current:(!restrictToCurrentMenu&&action==="plant_seed"&&key==="seed")?{type:["string","null"],description:"Held seed packet ID, or null when no seeds are held."}:field.enum&&liveEnum?{type:field.type}:field;
    }
    return [object(fields)];
  });
  const tool=integratedQueueTool(mental);
  const physical=(variants:unknown[])=>object({choice:{anyOf:variants},goal:{type:["string","null"]},
    intentDisposition:{type:"string",enum:["keep","complete","abandon"]}});
  const now=tool.parameters.properties.now as {anyOf:unknown[]};
  if(choices.length)now.anyOf.unshift(physical(choices));
  // Keep the changing travel IDs after the stable variants. The runtime menu
  // still checks the exact same IDs before allowing any movement.
  if(fixedTravelSchema||(menu.tools.includes("travel_to_object")&&menu.travelObjectIds?.length))
    now.anyOf.push(physical([object({
      action:{type:"string",enum:["travel_to_object"]},
      objectId:fixedTravelSchema?{type:"string"}:{type:"string",enum:menu.travelObjectIds},
    })]));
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
