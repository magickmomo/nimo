import {decisionResponseFormat,type ActionMenu} from "../action-menu";
import {integratedQueueTool,type NativeAction} from "./integrated-queue";
import {DecisionFailure,decisionStage,firstStepDiagnostic} from "./decision-failure";

const object=(properties:Record<string,unknown>)=>({
  type:"object",properties,required:Object.keys(properties),additionalProperties:false,
});

// The catalogue describes capabilities. The current menu still validates every argument.
export function stableQueueTool(menu:ActionMenu,mental:NativeAction[],fixedTravelSchema=false){
  const variants=decisionResponseFormat({...menu,restAtNook:true},false,true).json_schema.schema.properties.toolCall as {
    anyOf:{properties?:Record<string,{type:string;enum?:string[]}>}[]
  };
  const choices=variants.anyOf.flatMap(({properties})=>{
    if(!properties||properties.name?.enum?.[0]==="travel_to_object")return [];
    const {name,...args}=properties;
    const fields:Record<string,unknown>={action:name};
    for(const [key,field] of Object.entries(args)){
      // Preserve fixed semantic choices (e.g. project status), never live IDs or counts.
      fields[key]=field.enum&&key!=="status"&&key!=="changeType"?{type:field.type}:field;
    }
    return [object(fields)];
  });
  const tool=integratedQueueTool(mental);
  const physical=(variants:unknown[])=>object({choice:{anyOf:variants},goal:{type:["string","null"]},
    intentDisposition:{type:"string",enum:["keep","complete","abandon"]}});
  const now=tool.parameters.properties.now as {anyOf:unknown[]};
  now.anyOf.unshift(physical(choices));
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
