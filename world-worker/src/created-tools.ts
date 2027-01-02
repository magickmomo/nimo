import type {PlantContainer} from "../../shared/world-model/plant-species";
import {MAX_TOOLS,DAILY_RUN_LIMIT,validToolId,utilityAvailability,utilityExecutionAvailability,utilityPlannerOperations,utilityReceipt,utilityOperation,utilityResetAt,type UtilityObservation} from "./decision/utility-capabilities";
export {MAX_TOOLS,DAILY_RUN_LIMIT,validToolId};
// World API v1: a projection of Nimo's own knowledge, never raw D1 or secrets.
export type WorldApiInput = {
  fullness:number; position:{x:number;y:number}; now:Date;
  garden:{inventory:{kind:string;water_units:number}[];plots:{id:string;x:number;y:number;stage:string;crop?:string|null}[];capacity:number;inventoryUsed:number;coins:number};
  food:{trees:{id:string;seen_fruit:string|null;last_seen_stock:number|null;last_inspected_at:string|null}[];inventory:{fruit:string}[]};
  flowers:{inventory:{kind:string}[]};
  visibleTiles:readonly {x:number;y:number}[];
  shopInspected:boolean;
  pots?:readonly PlantContainer[];
  groundItems?: readonly {id:string;kind:string;x:number;y:number}[];
};
export function worldApiSnapshot(input:WorldApiInput){
  const {garden,food,flowers}=input;
  return {
    version:1, time:input.now.toISOString(),
    self:{fullness:Math.round(input.fullness*100),position:{x:input.position.x+1,y:input.position.y+1}},
    inventory:{capacity:garden.capacity,used:garden.inventoryUsed,
      items:[...garden.inventory.map(i=>({kind:i.kind,waterUnits:i.water_units})),
        ...food.inventory.map(i=>({kind:i.fruit+"_fruit"})),...flowers.inventory.map(i=>({kind:i.kind}))]},
    garden:garden.plots.filter(p=>input.visibleTiles.some(t=>t.x===p.x+1&&t.y===p.y+1))
      .map(p=>({id:p.id,stage:p.stage,crop:p.stage==="empty"?null:p.crop??"turnip"})),
    trees:food.trees.filter(t=>t.last_inspected_at!==null).map(t=>({id:t.id,fruit:t.seen_fruit,
      lastSeenStock:t.last_seen_stock,lastInspectedAt:t.last_inspected_at})),
    coins:input.shopInspected?garden.coins:null,
    pots:(input.pots??[]).filter(p=>!p.position||input.visibleTiles.some(t=>t.x===p.position!.x+1&&t.y===p.position!.y+1)).map(p=>({...p,position:p.position?{x:p.position.x+1,y:p.position.y+1}:null})),
    groundItems:(input.groundItems??[]).filter(i=>input.visibleTiles.some(t=>t.x===i.x&&t.y===i.y)).map(({id,kind,x,y})=>({id,kind,x,y})),
  };
}
export type WorldApiSnapshot=ReturnType<typeof worldApiSnapshot>;
// One compact description for both the planner and the authoring actor. Arrays
// are actual return values, not objects containing a second collection field.
export const WORLD_API_SHAPES="self():{fullness,position:{x,y}}; inventory():{capacity,used,items:[{kind,waterUnits?}]}; garden():[{id,crop:string|null,stage:empty|dry|growing|ready}] visible only; trees():[{id,fruit,lastSeenStock,lastInspectedAt}]; coins():number|null; time():ISO; groundItems():[{id,kind,x,y}] visible only; pots():[{id,stage,species,position,readyAt}] carried or visible";
export const WORLD_API_GUIDE="export default world=>...; world methods: "+WORLD_API_SHAPES+"; sync JSON<=900B; no imports/network/writes.";
export const MAX_SOURCE_BYTES=4000, MAX_OUTPUT_BYTES=900;
const bytes=(s:string)=>new TextEncoder().encode(s).length;
export type ToolOperation="save"|"test"|"register"|"unregister";
export type ManageTool={name:"manage_tool";operation:ToolOperation;toolId:string;description:string|null;source:string|null};
export type RunTool={name:"run_tool";toolId:string};
export function validateCreatedTool(raw:Record<string,unknown>):ManageTool|RunTool {
  if(!validToolId(raw.toolId))throw Error("Invalid utility ID");
  if(raw.name==="run_tool")return {name:"run_tool",toolId:raw.toolId};
  const {operation,description,source}=raw;
  if(operation==="save"){
    if(typeof description!=="string"||!description.trim()||bytes(description)>120||
      typeof source!=="string"||!source.trim()||bytes(source)>MAX_SOURCE_BYTES)throw Error("Invalid utility draft");
    return {name:"manage_tool",operation,toolId:raw.toolId,description:description.trim(),source};
  }
  if(operation!=="test"&&operation!=="register"&&operation!=="unregister")throw Error("Invalid utility operation");
  if(description!==null||source!==null)throw Error("Only save accepts description and source");
  return {name:"manage_tool",operation,toolId:raw.toolId,description:null,source:null};
}
// No utility source is evaluated in the world Worker. The isolated Worker receives
// only an explicit snapshot, no host bindings and no outbound network access.
// The isolated module is untrusted. Only a fixed diagnostic code crosses the
// error channel; never return exception text, stacks, arbitrary property names,
// source, response bodies, or host errors as instructions to the actor.
const DIAGNOSTICS={
  missing_map:"Cannot read map on undefined or null. Check the API return shape.",
  missing_value:"Cannot access a property on undefined or null. Check the API return shape.",
  not_callable:"A value is not a function. Check its type and the API return shape.",
  type_error:"TypeError during execution. Check value types and API return shapes.",
  reference_error:"ReferenceError during execution. Check variable names and scope.",
  runtime_error:"JavaScript threw during execution. Check the code.",
  async_result:"Return synchronous JSON, not a Promise.",
  non_json:"Return a JSON-serializable value.",
  oversized:"Return JSON within 900 bytes.",
  unavailable:"Sandbox could not complete execution. Check syntax or retry later.",
} as const;
type DiagnosticCode=keyof typeof DIAGNOSTICS;
export class UtilityExecutionError extends Error {
  constructor(readonly code:DiagnosticCode){super("Utility execution failed: "+DIAGNOSTICS[code]);}
}
function diagnosticCode(value:string|null):DiagnosticCode{
  return value!==null&&Object.prototype.hasOwnProperty.call(DIAGNOSTICS,value)?value as DiagnosticCode:"unavailable";
}
export const SANDBOX_WRAPPER=`
import run from "./utility.js";
const fail=code=>new Response(null,{status:422,headers:{"x-nimo-utility-error":code}});
export default { async fetch(request) {
  try {
    const s=await request.json();
    const read=key=>()=>structuredClone(s[key]);
    const world=Object.freeze({self:read("self"),inventory:read("inventory"),garden:read("garden"),
      trees:read("trees"),coins:read("coins"),time:read("time"),groundItems:read("groundItems"),pots:read("pots")});
    const value=run(world);
    if(value&&typeof value.then==="function")return fail("async_result");
    let json;
    try{json=JSON.stringify(value);}catch{return fail("non_json");}
    if(typeof json!=="string")return fail("non_json");
    if(new TextEncoder().encode(json).length>${MAX_OUTPUT_BYTES})return fail("oversized");
    return new Response(json,{headers:{"Content-Type":"application/json"}});
  } catch(error) {
    if(error instanceof TypeError){
      const message=error.message;
      if(typeof message==="string"){
        if(/^Cannot read properties of (undefined|null) [(]reading 'map'[)]$/.test(message))return fail("missing_map");
        if(message.startsWith("Cannot read properties of undefined")||message.startsWith("Cannot read properties of null"))return fail("missing_value");
        if(message.endsWith("is not a function"))return fail("not_callable");
      }
      return fail("type_error");
    }
    return fail(error instanceof ReferenceError?"reference_error":"runtime_error");
  }
}};
`;
// Structural binding keeps this feature independent of Wrangler's generated types.
export interface UtilityLoader {
  load(options:{compatibilityDate:string;mainModule:string;modules:Record<string,string>;
    globalOutbound:null;limits:{cpuMs:number;subRequests:number}}):{getEntrypoint():{fetch(request:Request):Promise<Response>}};
}
export async function sandboxRun(loader:UtilityLoader,source:string,snapshot:WorldApiSnapshot):Promise<string>{
  if(bytes(source)>MAX_SOURCE_BYTES)throw Error("Utility source too large");
  try {
    const worker=loader.load({compatibilityDate:"2026-10-01",mainModule:"index.js",
      modules:{"index.js":SANDBOX_WRAPPER,"utility.js":source},globalOutbound:null,limits:{cpuMs:10,subRequests:0}});
    const response=await worker.getEntrypoint().fetch(new Request("https://utility.internal/run",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(snapshot)}));
    if(!response.ok) {
      const code=response.status===422?diagnosticCode(response.headers.get("x-nimo-utility-error")):"unavailable";
      void response.body?.cancel().catch(()=>{});
      throw new UtilityExecutionError(code);
    }
    if(!response.body)throw new UtilityExecutionError("non_json");
    const reader=response.body.getReader();
    let length=0;const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:false});let output="";
    try{
      for(;;){const {done,value}=await reader.read();if(done)break;
        length+=value.byteLength;if(length>MAX_OUTPUT_BYTES){void reader.cancel();throw new UtilityExecutionError("oversized");}
        output+=decoder.decode(value,{stream:true});}
      output+=decoder.decode();
    }finally{reader.releaseLock();}
    let canonical:string;
    try{canonical=JSON.stringify(JSON.parse(output));}catch{throw new UtilityExecutionError("non_json");}
    if(bytes(canonical)>MAX_OUTPUT_BYTES)throw new UtilityExecutionError("oversized");
    return canonical;
  }catch(error){throw error instanceof UtilityExecutionError?error:new UtilityExecutionError("unavailable");}
}
export type UtilitySummary={id:string;description:string;registered:number;tested:number;revision?:number;reviewRequested?:boolean};
type UtilityRow=UtilitySummary&{source:string;revision:number};
export async function listUtilities(db:D1Database,includeDrafts=false){
  return (await db.prepare("SELECT id,description,registered,tested,revision FROM created_tools WHERE registered=1 OR ?=1 ORDER BY id LIMIT 5")
    .bind(includeDrafts?1:0).all<UtilitySummary>()).results;
}
export async function remainingUtilityRuns(db:D1Database,now:Date){
 const row=await db.prepare("SELECT runs FROM created_tool_daily WHERE day=?").bind(now.toISOString().slice(0,10)).first<{runs:number}>();
 return Math.max(0,DAILY_RUN_LIMIT-(row?.runs??0));
}
// The registry is the durable draft ledger. A committed dry-run receipt for
// the *current revision* is evidence of a review request, never of a passed test.
const reviewReceipt=(id:string,revision:number)=>`Test requested for ${id} (revision ${revision}). Code execution is disabled; nothing ran or passed.`;
export async function listDryRunDrafts(db:D1Database):Promise<UtilitySummary[]>{
  const drafts=(await db.prepare(`SELECT id,description,revision,registered,tested,
    EXISTS(SELECT 1 FROM events INDEXED BY events_action_id WHERE action='CREATED_TOOL_TEST_REQUESTED' AND kind='tool'
      AND content='Test requested for '||created_tools.id||' (revision '||created_tools.revision||'). Code execution is disabled; nothing ran or passed.') AS requested
    FROM created_tools ORDER BY id LIMIT 5`).all<UtilitySummary&{requested:number}>()).results;
  return drafts.map(({requested,...draft})=>({...draft,reviewRequested:!!requested}));
}
export async function observeUtilities(db:D1Database,dryRun:boolean,canExecute:boolean,atTerminal:boolean,now:Date){
  if(!dryRun&&!canExecute)return undefined;
  const rows=dryRun?await listDryRunDrafts(db):await listUtilities(db,true);
  return {rows,mode:dryRun?"draft_only" as const:"execution" as const,atTerminal,remaining:dryRun?0:await remainingUtilityRuns(db,now),resetAt:utilityResetAt(now)};
}
export function utilityPlannerCardFromObservation(observation:UtilityObservation|undefined){
  if(!observation||observation.mode==="disabled")return undefined;
  const dryRun=observation.mode==="draft_only";
  const quota=utilityExecutionAvailability(observation);
  return {mode:dryRun?"draft_only" as const:"execution" as const,location:"terminal_001",api:WORLD_API_SHAPES,
    readOnly:true,maxTools:MAX_TOOLS,...(!dryRun?{remaining:observation.remaining,resetAt:observation.resetAt,executionAvailability:quota}:{}),existing:observation.rows.map(r=>({id:r.id,purpose:r.description,
      ...(r.revision!==undefined?{revision:r.revision}:{}),
      stage:dryRun?(r.reviewRequested?"awaiting_execution":"draft_saved"):(r.registered?"registered":r.tested?"tested":"draft_saved"),available:utilityPlannerOperations(r.id,observation)}))};
}
export async function utilityPlannerCard(db:D1Database,dryRun:boolean,canExecute:boolean,now=new Date()){
  return utilityPlannerCardFromObservation(await observeUtilities(db,dryRun,canExecute,true,now));
}
async function reserveRun(db:D1Database,now:Date){
  const result=await db.prepare("INSERT INTO created_tool_daily(day,runs) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET runs=runs+1 WHERE runs<"+DAILY_RUN_LIMIT)
    .bind(now.toISOString().slice(0,10)).run();
  if(!result.meta.changes)throw Error("Daily utility execution limit reached");
}
async function saveUtility(db:D1Database,checked:ManageTool){
    const id=checked.toolId;
    const result=await db.prepare("INSERT INTO created_tools(id,description,source,revision,tested,registered) SELECT ?,?,?,1,0,0 WHERE EXISTS(SELECT 1 FROM created_tools WHERE id=?) OR (SELECT count(*) FROM created_tools)<"+MAX_TOOLS+" ON CONFLICT(id) DO UPDATE SET description=excluded.description,source=excluded.source,revision=revision+1,tested=0,registered=0 RETURNING revision")
      .bind(id,checked.description,checked.source,id).first<{revision:number}>();
    if(!result)throw Error("Utility limit reached");
    return "Saved utility draft "+id+" (revision "+result.revision+").";
}
export async function requestUtilityTest(db:D1Database,call:ManageTool|RunTool){
  const checked=validateCreatedTool(call);
  if(checked.name!=="manage_tool"||(checked.operation!=="save"&&checked.operation!=="test"))throw Error("Utility execution unavailable");
  if(checked.operation==="save")return {event:"CREATED_TOOL_OK",message:await saveUtility(db,checked)};
  // Deliberately never read source, reserve an execution, or change test/registration state.
  const draft=await db.prepare("SELECT revision FROM created_tools WHERE id=?").bind(checked.toolId).first<{revision:number}>();
  if(!draft)throw Error("Utility not found");
  const message=reviewReceipt(checked.toolId,draft.revision);
  const waiting=await db.prepare("SELECT id FROM events INDEXED BY events_action_id WHERE action='CREATED_TOOL_TEST_REQUESTED' AND kind='tool' AND content=? LIMIT 1").bind(message).first<{id:number}>();
  if(waiting)throw Error("This utility revision is already awaiting execution");
  return {event:"CREATED_TOOL_TEST_REQUESTED",message};
}
export async function operateUtility(db:D1Database,loader:UtilityLoader,call:ManageTool|RunTool,snapshot:WorldApiSnapshot,now:Date){
  const checked=validateCreatedTool(call);
  const id=checked.toolId;
  if(checked.name==="manage_tool"&&checked.operation==="save")return await saveUtility(db,checked);
  const row=await db.prepare("SELECT id,description,source,revision,tested,registered FROM created_tools WHERE id=?").bind(id).first<UtilityRow>();
  if(!row)throw Error("Utility not found");
  const operation=utilityOperation(checked);
  const availability=utilityAvailability(operation,id,{rows:[row],atTerminal:true,remaining:await remainingUtilityRuns(db,now),resetAt:utilityResetAt(now)});
  if(availability.status!=="available")throw Error(availability.reason);
  if(checked.name==="manage_tool"){
    if(checked.operation==="unregister"){
      // Keep the source, so Nimo can revise and register it again.
      const result=await db.prepare("UPDATE created_tools SET registered=0 WHERE id=? AND revision=? AND registered=1").bind(id,row.revision).run();
      if(!result.meta.changes)throw Error("Utility changed during unregister");
      return utilityReceipt("unregister",id,row.revision);
    }
    if(checked.operation==="register"){
      const result=await db.prepare("UPDATE created_tools SET registered=1 WHERE id=? AND revision=? AND tested=1 AND registered=0").bind(id,row.revision).run();
      if(!result.meta.changes)throw Error("Test the current revision successfully before registering");
      return utilityReceipt("register",id,row.revision);
    }
  }
  await reserveRun(db,now);
  // A failed retest invalidates the old approval; a new revision can never inherit it.
  if(checked.name==="manage_tool"){
    const result=await db.prepare("UPDATE created_tools SET tested=0,registered=0 WHERE id=? AND revision=?").bind(id,row.revision).run();
    if(!result.meta.changes)throw Error("Utility changed before test");
  }
  let output:string;
  try{output=await sandboxRun(loader,row.source,snapshot);}
  catch(error){
    const code=error instanceof UtilityExecutionError?error.code:"unavailable";
    throw Error("Utility "+operation+" "+id+" (revision "+row.revision+"): "+DIAGNOSTICS[code]);
  }
  if(checked.name==="manage_tool"){
    const result=await db.prepare("UPDATE created_tools SET tested=1 WHERE id=? AND revision=?").bind(id,row.revision).run();
    if(!result.meta.changes)throw Error("Utility changed during test");
  }else{
    const current=await db.prepare("SELECT revision FROM created_tools WHERE id=? AND revision=? AND registered=1 AND tested=1").bind(id,row.revision).first();
    if(!current)throw Error("Utility changed during invocation");
  }
  return utilityReceipt(checked.name==="manage_tool"?"test":"run",id,row.revision,output);
}
