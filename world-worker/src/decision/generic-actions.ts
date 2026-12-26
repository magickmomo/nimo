// The model-facing vocabulary is deliberately separate from persisted action IDs.
// Every alias resolves to exactly one existing action; execution and receipts
// continue to use the original IDs (including queued actions in older saves).
import {decisionResponseFormat,type ActionMenu} from "../action-menu";
import {integratedQueueTool,type NativeAction} from "./integrated-queue";
import {integratedActions} from "./action-sequence";
import {DecisionFailure,decisionStage,firstStepDiagnostic} from "./decision-failure";

type Alias={action:string; selector?:{key:"kind"|"operation";value:string}; field?:string; fixedTarget?:string};
const alias=(action:string,field?:string,kind?:string):Alias=>({action,field,...(kind?{selector:{key:"kind",value:kind}}:{})});
const operation=(action:string,value:string,field?:string):Alias=>({action,field,selector:{key:"operation",value}});
const aliases:Record<string,Alias>={
  travel_to:alias("travel",undefined,"tile"),
  travel_to_object:alias("travel","objectId","object"),
  inspect:alias("inspect","direction","direction"),
  inspect_artwork:alias("inspect","sketchId","artwork"),
  inspect_discovery_marker:alias("inspect",undefined,"marker"),
  remember_object:alias("note","objectId"),
  pick_fruit:alias("collect","treeId","fruit"),
  pick_flowers:alias("collect","patchId","flowers"),
  take_can:{...alias("collect",undefined,"equipment"),fixedTarget:"watering_can"},
  fill_can:{...alias("fill"),fixedTarget:"watering_can"},
  edit_wildflower_patch:alias("edit_world","patchId","wildflower_patch"),
  plant_seed:alias("plant","plotId","plot"),
  plant_wildflower_seed:alias("plant","direction","wildflower"),
  discard_fruit:alias("discard","fruit","fruit"),
  discard_wildflower:alias("discard","kind","garden_item"),
  eat_item:alias("eat","item"),
  buy_item:alias("buy","itemId"),
  sell_item:operation("sell","quote","item"),
  confirm_sale:operation("sell","confirm"),
  cancel_sale:operation("sell","cancel"),
  water_plot:alias("water","plotId"),
  harvest_crop:alias("harvest","plotId"),
  create_project:operation("project","create"),
  update_project:operation("project","update","projectId"),
  start_sketch:operation("sketch","start"),
  draw_strokes:operation("sketch","draw","sketchId"),
  finish_sketch:operation("sketch","finish","sketchId"),
  set_sketch_paper:operation("sketch","paper","sketchId"),
  review_sketch:operation("sketch","review","sketchId"),
  undo_sketch_stroke:operation("sketch","undo","sketchId"),
  hang_artwork:alias("display","sketchId","artwork"),
  ask_oracle:{...alias("ask"),fixedTarget:"oracle"},
  expand_world:alias("propose_world_change"),
};
export function genericActionName(name:string){return aliases[name]?.action??name;}
export function genericActionNames(names:readonly string[]){return [...new Set(names.map(genericActionName))];}
function actionLabel(name:string){
  const spec=aliases[name];
  return spec?spec.action+(spec.selector?":"+spec.selector.value:""):name;
}
function routeLabel(key:string){return key.replace(/^[a-z_]+/,actionLabel);}

type Field={type?:string|string[];enum?:unknown[];[key:string]:unknown};
type Variant={properties?:Record<string,Field>};
// These references are scoped to this decision only. Never store a reference
// in a receipt, memory, or queue: translate it to the actual object ID first.
const actionTargets=(menu:ActionMenu,name:string,field:string):readonly unknown[]|undefined=>{
  const variant=variants(menu,false).find(v=>v.name===name);
  return variant?.fields[field]?.enum;
};
const travelTargets=(menu:ActionMenu)=>menu.tools.includes("travel_to_object")?menu.travelObjectIds??[]:[];
const travelReference=(ids:readonly string[]|undefined,stable:boolean):Field=>
  ({type:"integer",...(stable?{}:{enum:(ids??[]).map((_,i)=>i+1)})});
const objectAtReference=(target:unknown,ids:readonly string[])=>
  typeof target==="number"&&Number.isSafeInteger(target)&&target>=1?ids[target-1]:undefined;
const literal=(value:string)=>({type:"string",enum:[value]});
const object=(properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
function variants(menu:ActionMenu,catalogue:boolean){
  return (decisionResponseFormat(menu,false,catalogue,catalogue?undefined:menu.harvestPlotIds)
    .json_schema.schema.properties.toolCall as {anyOf:Variant[]}).anyOf.flatMap(v=>{
      const name=v.properties?.name?.enum?.[0];
      return typeof name==="string"&&v.properties&& (catalogue||menu.tools.includes(name))
        ?[{name,fields:v.properties}]:[];
    });
}
function genericFields(name:string,fields:Record<string,Field>,stable:boolean){
  const spec=aliases[name];
  const result:Record<string,Field>={action:literal(spec?.action??name)};
  if(spec?.selector)result[spec.selector.key]=literal(spec.selector.value);
  if(spec?.fixedTarget)result.target=literal(spec.fixedTarget);
  for(const [key,field] of Object.entries(fields)){
    if(key==="name")continue;
    // Dynamic IDs are intentionally in live availability, not the cached schema.
    const fixed=["status","changeType","operation"].includes(key);
    let value=stable&&field.enum&&!fixed?{type:field.type}:field;
    if(name==="travel_to_object"&&key==="objectId")value=travelReference(field.enum as string[]|undefined,stable);
    if(stable&&key==="direction")value={type:"string",enum:["north","south","east","west"]};
    if(stable&&name==="edit_wildflower_patch"&&key==="destination")value={type:"string",enum:["north","south","east","west","clear"]};
    if(stable&&name==="manage_tool"&&key==="operation")value={type:"string",enum:["save","test","register","unregister"]};
    result[spec?.field===key?"target":key]=value;
  }
  return result;
}

// Merge equal argument shapes with only a differing single selector. This
// avoids duplicating the entire pick/discard/plant or sketch-review schema.
function compactChoices(choices:Record<string,Field>[],stable=false){
  // A generic action with a target shouldn't need a different verbose JSON
  // object for every kind of target. At the steady-state cache boundary share
  // simple argument shapes. The exact action/kind/target combination is still
  // validated against the current menu by the decoder and native validator.
  // Recovery retains the individually constrained variants.
  if(stable){
    for(const keys of [["action","kind","target"],["action","target"],["action","operation","target"]]){
      const matching=choices.filter(c=>!(c.action.enum?.[0]==="travel"&&c.kind?.enum?.[0]==="object")&&Object.keys(c).length===keys.length&&keys.every(k=>Object.hasOwn(c,k))&&
        keys.filter(k=>k!=="target").every(k=>c[k].enum?.length===1));
      if(matching.length<2)continue;
      const first=choices.indexOf(matching[0]);
      const types=[...new Set(matching.flatMap(c=>Array.isArray(c.target.type)?c.target.type:[c.target.type!]))];
      const combined=Object.fromEntries(keys.map(k=>[k,k==="target"?{type:types.length===1?types[0]:types}:
        {type:"string",enum:[...new Set(matching.flatMap(c=>c[k].enum!))]}])) as Record<string,Field>;
      choices=choices.filter(c=>!matching.includes(c));
      choices.splice(first,0,combined);
    }
  }
  const merged:Record<string,Field>[]=[];
  for(const value of choices){
    const key=value.kind?"kind":value.operation?.enum?.length===1?"operation":"action";
    const comparable=(v:Record<string,Field>)=>JSON.stringify(Object.fromEntries(Object.entries(v).filter(([k])=>k!==key)));
    const existing=merged.find(v=>v[key]?.enum&&value[key]?.enum&&comparable(v)===comparable(value));
    if(existing)existing[key]={...existing[key],enum:[...new Set([...existing[key].enum!,...value[key].enum!])]};
    else merged.push(value);
  }
  return merged.map(object);
}
type CatalogueOptions={websites:boolean;utilities:boolean;utilityExecution:boolean};
export function genericQueueTool(menu:ActionMenu,mental:NativeAction[],options:CatalogueOptions,recover=false){
  // Stable across positions, inventory, IDs, and terminal sessions. Config
  // changes intentionally invalidate the cache once; no disabled capability
  // grants permission just because it has a schema.
  const catalogue:ActionMenu={
    ...menu,tools:menu.worldEditing?["edit_wildflower_patch"]:[],
    restAtNook:!menu.restDisabled,restAnywhere:!menu.restDisabled,
    websiteProjects:options.websites,websitePublishing:true,websiteCard:undefined,
    createdTools:options.utilities?[]:undefined,utilityDryRun:!options.utilityExecution,
  };
  const choices=variants(recover?menu:catalogue,!recover).map(({name,fields})=>{
    if(recover&&name==="eat_item"&&!(actionTargets(menu,name,"item")?.length))return null;
    const choice=genericFields(name,fields,!recover);
    if(!recover&&name==="manage_tool"&&!options.utilityExecution)choice.operation={type:"string",enum:["save","test"]};
    return choice;
  }).filter((fields):fields is Record<string,Field>=>fields!==null)
    .filter(fields=>Object.values(fields).every(field=>field.enum?.length!==0));
  const tool=integratedQueueTool(mental);
  const now=tool.parameters.properties.now as {anyOf:unknown[]};
  if(choices.length)now.anyOf.unshift(object({choice:{anyOf:compactChoices(choices,!recover)},goal:{type:["string","null"]},
    intentDisposition:{type:"string",enum:["keep","complete","abandon"]}}));
  // The same vocabulary applies to short sequences. The existing queue
  // executor rechecks each step against live state before it can execute.
  const tail=integratedActions.map(name=>{
    const spec=aliases[name];
    return {action:literal(spec.action),...(spec.selector?{[spec.selector.key]:literal(spec.selector.value)}:{}),
      target:name==="travel_to_object"?travelReference(travelTargets(menu),!recover):spec.fixedTarget?literal(spec.fixedTarget):{type:"string"}};
  });
  Object.assign(tool.parameters.properties.next as object,{items:{anyOf:compactChoices(tail.filter(fields=>Object.values(fields).every(field=>field.enum?.length!==0)),true)}});
  return tool;
}

// Live offers use exactly the same fields as the model action. Only include
// actions in the real menu; include all restricted values, including artwork
// IDs, sale quantities and permitted website/utility operations.
export function genericLocalOffers(menu:ActionMenu){
  return variants(menu,false).flatMap(({name,fields})=>{
    if(name==="eat_item"&&!fields.item?.enum?.length)return [];
    const generic=genericFields(name,fields,false);
    if(Object.values(generic).some(field=>field.enum?.length===0))return [];
    const result:Record<string,unknown>={action:generic.action.enum![0]};
    for(const [key,value] of Object.entries(generic)){
      if(name==="travel_to_object"&&key==="target"){
        result.target=travelTargets(menu).map((id,i)=>`${i+1}=${id}`).join(" ");
        continue;
      }
      if(key==="action"||!value.enum)continue;
      result[key]=value.enum.length===1?value.enum[0]:value.enum;
    }
    return [Object.keys(result).length===1?result.action:result];
  });
}
export function genericAvailability(menu:ActionMenu,travel?:{travelIncluded:Record<string,string>;missing:string[]}){
  return {availableHere:genericLocalOffers(menu),
    ...(menu.saleQuote?{sale:menu.saleQuote}:{}),
    ...(travel?{travelIncluded:Object.fromEntries(Object.entries(travel.travelIncluded).map(([k,v])=>[routeLabel(k),v])),
      missing:travel.missing.map(routeLabel)}:{})};
}

function resolveAction(action:unknown,args:Record<string,unknown>){
  if(typeof action!=="string")return undefined;
  const candidates=Object.entries(aliases).filter(([,s])=>s.action===action);
  // Do not accept old specialized action names as an alternate vocabulary.
  if(!candidates.length)return Object.hasOwn(aliases,action)?undefined:{name:action,spec:undefined};
  const match=candidates.find(([,s])=>!s.selector||args[s.selector.key]===s.selector.value);
  return match?{name:match[0],spec:match[1]}:undefined;
}
function decodePhysical(choice:Record<string,unknown>,destinations:readonly string[]){
  const {action,...args}=choice;
  const resolved=resolveAction(action,args);
  if(!resolved)throw new DecisionFailure("plan_step_invalid","Choose an offered action and kind",firstStepDiagnostic("choice_invalid",undefined));
  const {name,spec}=resolved;
  if(spec?.selector)delete args[spec.selector.key];
  if(spec?.fixedTarget){
    if(args.target!==spec.fixedTarget)throw new DecisionFailure("plan_step_invalid","Choose the offered target",firstStepDiagnostic("choice_invalid",name));
    delete args.target;
  }
  if(spec?.field){
    // Do not allow the model to bypass the generic contract with both keys.
    if(!Object.hasOwn(args,"target")||Object.hasOwn(args,spec.field))throw new DecisionFailure("plan_step_invalid","Use the generic target",firstStepDiagnostic("choice_invalid",name));
    if(name==="travel_to_object"){
      const id=objectAtReference(args.target,destinations);
      if(id===undefined)throw new DecisionFailure("plan_first_step_unavailable","Choose a numbered destination from the current travel offer",firstStepDiagnostic("enum_mismatch",name,{name:"objectId",count:destinations.length}));
      args[spec.field]=id;
    }else args[spec.field]=args.target;
    delete args.target;
  }
  return {action:name,...args};
}
/** Decode only the wrapper. The existing strict native choice validator checks
 * all current permissions, enum values and arguments after this translation. */
export function unpackGenericChoice(raw:string|undefined,menu?:ActionMenu){
  const destinations=menu?travelTargets(menu):[];
  return decisionStage("tool_arguments_invalid",()=>{
    const parsed=JSON.parse(raw??"{}");
    if(!parsed?.now?.choice){
      if(["think","remember","request","write_journal","update_intention","reply"].includes(parsed?.now?.action))return raw;
      throw new DecisionFailure("plan_step_invalid","Use the generic physical choice",firstStepDiagnostic("choice_invalid",undefined));
    }
    const {choice,goal,intentDisposition}=parsed.now;
    if(typeof choice!=="object"||Array.isArray(choice)||choice===null)
      throw new DecisionFailure("plan_step_invalid","Invalid action",firstStepDiagnostic("choice_invalid",undefined));
    const next=Array.isArray(parsed.next)?parsed.next.map((step:Record<string,unknown>|null)=>{
      if(!step||typeof step!=="object"||Array.isArray(step))return null;
      const resolved=resolveAction(step.action,step);
      if(!resolved||!integratedActions.some(action=>action===resolved.name))return null;
      const {name,spec}=resolved;
      const target=name==="travel_to_object"?objectAtReference(step.target,destinations):step.target;
      if(typeof target!=="string")return null;
      if(spec?.fixedTarget&&step.target!==spec.fixedTarget)return null;
      const expected=["action","target",...(spec?.selector?[spec.selector.key]:[])];
      if(Object.keys(step).some(key=>!expected.includes(key)))return null;
      return {action:name,target:spec?.fixedTarget?"well_001":target,seed:null};
    }):parsed.next;
    return JSON.stringify({...parsed,now:{...decodePhysical(choice,destinations),goal,intentDisposition},next});
  });
}

export const GENERIC_ACTION_GUIDANCE="Use the action vocabulary in decide_turn: exact availableHere action, kind/operation and target. For object travel, use the integer before = from this turn's target list, not an ID or old number. Receipt names are not actions. travelIncluded choices require next=[]. Next uses the same vocabulary; stop on failure, meals, purchases, sales or single-step actions.";
