import {decisionResponseFormat,type ActionMenu} from "../action-menu";
import {integratedQueueTool,type NativeAction} from "./integrated-queue";
import {itemVerbName,normalizeInventoryChoice,normalizeInventoryTail} from "./inventory-verbs";
import {DecisionFailure,decisionStage} from "./decision-failure";

const object=(properties:Record<string,unknown>)=>({
  type:"object",properties,required:Object.keys(properties),additionalProperties:false,
});

// The catalogue describes capabilities. The current menu still validates every argument.
export function stableQueueTool(menu:ActionMenu,mental:NativeAction[],inventoryVerbs=false){
  const variants=decisionResponseFormat({...menu,restAtNook:true},false,true).json_schema.schema.properties.toolCall as {
    anyOf:{properties?:Record<string,{type:string;enum?:string[]}>}[]
  };
  const choices=variants.anyOf.flatMap(({properties})=>{
    if(!properties)return [];
    const {name,...args}=properties;
    const action=name?.enum?.[0];
    if(inventoryVerbs&&action&&itemVerbName(action)!==action)return [];
    const fields:Record<string,unknown>={action:name};
    for(const [key,field] of Object.entries(args)){
      // Preserve fixed semantic choices (e.g. project status), never live IDs or counts.
      fields[key]=field.enum&&key!=="status"&&key!=="changeType"?{type:field.type}:field;
    }
    return [object(fields)];
  });
  if(inventoryVerbs)for(const verb of ["eat","discard"]){
    choices.push(object({action:{type:"string",enum:[verb]},itemId:{type:"string"}}));
  }
  const tool=integratedQueueTool(mental,inventoryVerbs?itemVerbName:undefined);
  const physical=object({choice:{anyOf:choices},goal:{type:["string","null"]},
    intentDisposition:{type:"string",enum:["keep","complete","abandon"]}});
  const now=tool.parameters.properties.now as {anyOf:unknown[]};
  now.anyOf.unshift(physical);
  return tool;
}

export function unpackStableChoice(raw:string|undefined,inventoryVerbs=false){
  return decisionStage("tool_arguments_invalid",()=>{
    const parsed=JSON.parse(raw??"{}");
    if(!parsed?.now?.choice)return raw;
    const {choice,goal,intentDisposition}=parsed.now;
    if(typeof choice!=="object"||Array.isArray(choice)||typeof choice.action!=="string")
      throw new DecisionFailure("plan_step_invalid","Invalid physical action");
    return JSON.stringify({...parsed,
      now:{...(inventoryVerbs?normalizeInventoryChoice(choice):choice),goal,intentDisposition},
      next:inventoryVerbs?normalizeInventoryTail(parsed.next):parsed.next,
    });
  });
}
