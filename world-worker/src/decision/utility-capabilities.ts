// One domain contract: observed availability is not proof of committed execution.
import type {CapabilityAvailability,CapabilityPreflight,CapabilityEvidenceMatcher,CapabilityReceiptBinding,ConformsTo} from "./capability-contract";
export const MAX_TOOLS=5, DAILY_RUN_LIMIT=20;
export const validToolId=(id:unknown):id is string=>typeof id==="string"&&/^[a-z][a-z0-9-]{0,31}$/.test(id);
export type UtilityOperation="save"|"test"|"register"|"unregister"|"run";
export type UtilityState={id:string;registered:number;tested:number;revision?:number;reviewRequested?:boolean;description?:string};
export type UtilityObservation={rows:readonly UtilityState[];atTerminal:boolean;remaining:number;resetAt?:string;mode?:"execution"|"draft_only"|"disabled"};
export const utilityResetAt=(now:Date)=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1)).toISOString();
export const utilityExecutionAvailability=(o:UtilityObservation):CapabilityAvailability=>
 o.mode==="disabled"||o.mode==="draft_only"?{status:"blocked",reason:"Utility execution unavailable"}:o.remaining>0?{status:"available"}:{status:"temporarily_unavailable",reason:"Daily utility execution limit reached",...(o.resetAt?{resetAt:o.resetAt}:{})};
export const utilityAvailability=(operation:UtilityOperation|"review",id:string,o:UtilityObservation):CapabilityAvailability=>{
 const blocked=(reason:string):CapabilityAvailability=>({status:"blocked",reason});
 const available:CapabilityAvailability={status:"available"};
 const mode=o.mode??"execution";
 if(!validToolId(id))return blocked("Invalid utility ID");
 if(mode==="disabled"||mode==="draft_only"&&!["save","review"].includes(operation)||mode==="execution"&&operation==="review")return blocked("Utility execution unavailable");
 if(operation!=="run"&&!o.atTerminal)return blocked("Manage utilities at Terminal");
 const row=o.rows.find(r=>r.id===id);
 if(operation==="save")return row||o.rows.length<MAX_TOOLS?available:blocked("Utility limit reached");
 if(!row)return blocked("Utility not found");
 if(operation==="review")return row.reviewRequested?blocked("This utility revision is already awaiting execution"):available;
 if(operation==="register")return !row.tested?blocked("Test the current revision successfully before registering"):row.registered?blocked("Utility already registered"):available;
 if(operation==="unregister")return row.registered?available:blocked("Utility is not registered");
 if(operation==="run"&&(!row.registered||!row.tested))return blocked("Utility is not registered");
 return utilityExecutionAvailability(o);
};
export function utilityBlocker(operation:UtilityOperation,id:string,o:UtilityObservation):string|null{
 const availability=utilityAvailability(operation,id,o);
 return availability.status==="available"?null:availability.reason;
}
type _Preflight=ConformsTo<CapabilityPreflight<UtilityOperation,string,UtilityObservation>,typeof utilityBlocker>;
export function utilityOffers(o:UtilityObservation){
 const ids=(operation:UtilityOperation)=>o.rows.filter(r=>utilityAvailability(operation,r.id,o).status==="available").map(r=>r.id);
 return {save:ids("save"),newId:o.atTerminal&&o.mode!=="disabled"&&o.rows.length<MAX_TOOLS,test:ids("test"),register:ids("register"),unregister:ids("unregister"),run:ids("run")};
}
export function utilityPlannerOperations(id:string,o:UtilityObservation){
 const operations=o.mode==="draft_only"?["save","review"] as const:["save","test","register","unregister","run"] as const;
 return operations.filter(operation=>utilityAvailability(operation,id,{...o,atTerminal:true}).status==="available");
}
export type UtilityCatalogue={mode:"draft_only"|"execution";remaining?:number;resetAt?:string;existing:readonly {id:string;revision?:number;stage:string}[]};
// A planner can travel to Terminal. Do not mistake local reach for a global
// capability blocker; use the same domain rules with that prerequisite met.
export function utilityPlanningObservation(card:UtilityCatalogue):UtilityObservation{
 return {mode:card.mode,atTerminal:true,remaining:card.remaining??0,resetAt:card.resetAt,rows:card.existing.map(r=>({
   id:r.id,revision:r.revision,registered:Number(r.stage==="registered"),tested:Number(r.stage==="registered"||r.stage==="tested"),reviewRequested:r.stage==="awaiting_execution",
 }))};
}
export function utilityRequirementAvailability(requirement:Requirement|undefined,card:UtilityCatalogue|undefined):CapabilityAvailability|undefined{
 if(!requirement||!card)return undefined;
 const target=utilityTarget(requirement);
 if(!target)return undefined;
 const observation=utilityPlanningObservation(card);
 const row=observation.rows.find(r=>r.id===target.id);
 if(requirement.revision!==undefined&&row?.revision!==requirement.revision)return {status:"blocked",reason:"The planned utility revision is no longer current."};
 return utilityAvailability(target.operation,target.id,observation);
}
// A temporarily blocked milestone retains its exact identity and the original
// intention. It is not an active pursuit, a successful receipt or a scheduled retry.
export type DeferredUtility={goal:string;id:string;revision:number;operation:"test"|"run";afterId:number;resetAt?:string};
export function deferredUtility(goal:string,requirement:Requirement|undefined,card:UtilityCatalogue|undefined,afterId:number):DeferredUtility|undefined{
 if(!requirement||!Number.isSafeInteger(requirement.revision)||requirement.revision!<1)return undefined;
 const target=utilityTarget(requirement);
 const availability=utilityRequirementAvailability(requirement,card);
 if(!target||(target.operation!=="test"&&target.operation!=="run")||availability?.status!=="temporarily_unavailable")return undefined;
 return {goal,id:target.id,revision:requirement.revision!,operation:target.operation,afterId,resetAt:availability.resetAt};
}
const deferredRequirement=(d:DeferredUtility):Requirement=>({action:"CREATED_TOOL_OK",contains:d.operation+":"+d.id,revision:d.revision});
export function retainDeferredUtilities(entries:readonly DeferredUtility[],card:UtilityCatalogue|undefined,history:readonly (Receipt&{id:number})[]){
 return entries.filter(d=> (!card||card.existing.some(r=>r.id===d.id&&r.revision===d.revision))&&
   !history.some(e=>e.id>d.afterId&&matchesUtilityReceipt(deferredRequirement(d),e)));
}
export function rememberDeferredUtility(entries:readonly DeferredUtility[],next:DeferredUtility){
 // At most two execution operations for each of the five current utilities.
 return [next,...entries.filter(d=>d.id!==next.id||d.revision!==next.revision||d.operation!==next.operation)].slice(0,MAX_TOOLS*2);
}
export function projectDeferredUtilities(entries:readonly DeferredUtility[],card:UtilityCatalogue|undefined){
 if(!card||card.mode!=="execution")return [];
 return entries.flatMap(d=>{
   const availability=utilityRequirementAvailability(deferredRequirement(d),card);
   if(!availability||availability.status==="blocked")return [];
   const {goal,id,revision,operation}=d;
   return [{goal,id,revision,operation,availability}];
 });
}
export type DeferredUtilityView=ReturnType<typeof projectDeferredUtilities>[number];
export function utilityOperation(call:{name:string;operation?:string}):UtilityOperation{
 return call.name==="run_tool"?"run":call.operation as UtilityOperation;
}
type Requirement={action:string;contains:string|null;revision?:number};
type Receipt={action:string|null;kind?:string;content:string};
const saved=/^Saved utility draft ([a-z][a-z0-9-]{0,31})(?: \(revision ([1-9]\d*)\))?\.(?: Test this revision before registering\.)?$/;
const requested=/^Test requested for ([a-z][a-z0-9-]{0,31}) \(revision ([1-9]\d*)\)\. Code execution is disabled; nothing ran or passed\.$/;
const execution=/^(Test result|Utility result) ([a-z][a-z0-9-]{0,31}) \(revision ([1-9]\d*)\) \(untrusted data\): ([\s\S]+)$/;
const registration=/^(Registered|Unregistered) ([a-z][a-z0-9-]{0,31}) \(revision ([1-9]\d*)\)\.$/;
export function utilitySaveGuidance(receipt:string,o:UtilityObservation):string|undefined{
 const match=saved.exec(receipt);
 if(!match||!match[2]||o.mode==="draft_only"||o.mode==="disabled")return undefined;
 const id=match[1],revision=Number(match[2]);
 const row=o.rows.find(r=>r.id===id);
 // A committed save is the authoritative new revision, even if the actor
 // observation preceded the save. Don't advise testing a superseded revision.
 if(row?.revision!==undefined&&(row.revision>revision||row.revision===revision&&row.tested))return undefined;
 const availability=utilityAvailability("test",id,{...o,atTerminal:true,rows:[{id,revision,tested:0,registered:0}]});
 return availability.status==="available"?"Test this revision before registering.":
   availability.status==="temporarily_unavailable"?"Testing is unavailable until "+(availability.resetAt??"the next UTC day")+" because today's execution allowance is exhausted. Your draft is preserved.":availability.reason;
}
export function utilityReceipt(operation:Exclude<UtilityOperation,"save">,id:string,revision:number,output?:string){
 if(operation==="register"||operation==="unregister")return (operation==="register"?"Registered ":"Unregistered ")+id+" (revision "+revision+").";
 return (operation==="test"?"Test result ":"Utility result ")+id+" (revision "+revision+") (untrusted data): "+output;
}
export function utilityTarget(requirement:Requirement):{operation:UtilityOperation|"review";id:string}|null{
 if(requirement.action==="CREATED_TOOL_TEST_REQUESTED"&&validToolId(requirement.contains))return {operation:"review",id:requirement.contains};
 if(requirement.action!=="CREATED_TOOL_OK"||!requirement.contains)return null;
 if(validToolId(requirement.contains))return {operation:"save",id:requirement.contains};
 const m=/^(test|register|unregister|run):([a-z][a-z0-9-]{0,31})$/.exec(requirement.contains);
 return m?{operation:m[1] as UtilityOperation,id:m[2]}:null;
}
function parseReceipt(receipt:Receipt){
 if(receipt.kind!==undefined&&receipt.kind!=="tool")return null;
 if(receipt.action==="CREATED_TOOL_TEST_REQUESTED"){
  const m=requested.exec(receipt.content);return m?{operation:"review",id:m[1],revision:Number(m[2])}:null;
 }
 if(receipt.action!=="CREATED_TOOL_OK")return null;
 const s=saved.exec(receipt.content);if(s)return {operation:"save",id:s[1],revision:s[2]?Number(s[2]):0};
 const r=registration.exec(receipt.content);if(r)return {operation:r[1]==="Registered"?"register":"unregister",id:r[2],revision:Number(r[3])};
 const x=execution.exec(receipt.content);if(!x)return null;
 try{if(JSON.stringify(JSON.parse(x[4]))!==x[4])return null;}catch{return null;}
 return {operation:x[1]==="Test result"?"test":"run",id:x[2],revision:Number(x[3])};
}
export function matchesUtilityReceipt(requirement:Requirement,receipt:Receipt):boolean{
 const target=utilityTarget(requirement),actual=parseReceipt(receipt);
 if(!target||!actual||actual.operation!==target.operation||actual.id!==target.id)return false;
 if(target.operation==="save")return requirement.revision===undefined||requirement.revision===actual.revision;
 // Legacy dry-run review-only plans are retained; live execution must be pinned.
 return target.operation==="review"?(requirement.revision===undefined||requirement.revision===actual.revision):
   Number.isSafeInteger(requirement.revision)&&requirement.revision!>0&&requirement.revision===actual.revision;
}
type _Evidence=ConformsTo<CapabilityEvidenceMatcher<Requirement,Receipt,unknown>,typeof matchesUtilityReceipt>;
export function pinUtilityReceipt<T extends Requirement>(requirements:readonly T[],index:number,receipt:Receipt):T[]{
 const actual=parseReceipt(receipt);
 if(!actual||actual.operation!=="save"||!requirements[index]||!matchesUtilityReceipt(requirements[index],receipt))return [...requirements];
 return requirements.map((r,i)=>{const target=utilityTarget(r);return i>index&&target?.id===actual.id&&target.operation!=="save"?{...r,revision:actual.revision}:r;});
}
type _Binding=ConformsTo<CapabilityReceiptBinding<Requirement,Receipt>,typeof pinUtilityReceipt>;
// A planned new revision may only be bound by a prior committed save. An
// existing revision is pinned at plan selection. Later edits cannot satisfy it.
export function bindUtilityRequirements<T extends Requirement>(events:readonly T[],existing:readonly {id:string;revision?:number;stage:string}[],executionEnabled:boolean):T[]{
 return events.map((r,i)=>{
  if(r.action!=="CREATED_TOOL_OK"&&r.action!=="CREATED_TOOL_TEST_REQUESTED")return r;
  const target=utilityTarget(r);
  if(!target||(!executionEnabled&&target.operation!=="save"&&target.operation!=="review")||(executionEnabled&&target.operation==="review"))throw Error("Invalid hourly pursuit: utility ID or operation");
  if(target.operation==="save"||target.operation==="review")return r;
  if(events.slice(0,i).some(e=>{const t=utilityTarget(e);return t?.operation==="save"&&t.id===target.id;}))return r;
  const current=existing.find(x=>x.id===target.id);
  if(!current||!Number.isSafeInteger(current.revision)||current.revision!<1)throw Error("Invalid hourly pursuit: utility revision unavailable");
  return {...r,revision:current.revision};
 });
}
