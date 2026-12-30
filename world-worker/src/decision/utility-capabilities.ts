// One domain contract: observed availability is not proof of committed execution.
import type {CapabilityPreflight,CapabilityEvidenceMatcher,CapabilityReceiptBinding,ConformsTo} from "./capability-contract";
export const MAX_TOOLS=5, DAILY_RUN_LIMIT=20;
export const validToolId=(id:unknown):id is string=>typeof id==="string"&&/^[a-z][a-z0-9-]{0,31}$/.test(id);
export type UtilityOperation="save"|"test"|"register"|"unregister"|"run";
export type UtilityState={id:string;registered:number;tested:number;revision?:number};
export type UtilityObservation={rows:readonly UtilityState[];atTerminal:boolean;remaining:number};
export function utilityBlocker(operation:UtilityOperation,id:string,o:UtilityObservation):string|null{
 if(!validToolId(id))return "Invalid utility ID";
 if(operation!=="run"&&!o.atTerminal)return "Manage utilities at Terminal";
 const row=o.rows.find(r=>r.id===id);
 if(operation==="save")return row||o.rows.length<MAX_TOOLS?null:"Utility limit reached";
 if(!row)return "Utility not found";
 if(operation==="register")return !row.tested?"Test the current revision successfully before registering":row.registered?"Utility already registered":null;
 if(operation==="unregister")return row.registered?null:"Utility is not registered";
 if(operation==="run"&&(!row.registered||!row.tested))return "Utility is not registered";
 return o.remaining>0?null:"Daily utility execution limit reached";
}
type _Preflight=ConformsTo<CapabilityPreflight<UtilityOperation,string,UtilityObservation>,typeof utilityBlocker>;
export function utilityOffers(o:UtilityObservation){
 const ids=(operation:UtilityOperation)=>o.rows.filter(r=>utilityBlocker(operation,r.id,o)===null).map(r=>r.id);
 return {save:ids("save"),newId:o.atTerminal&&o.rows.length<MAX_TOOLS,test:ids("test"),register:ids("register"),unregister:ids("unregister"),run:ids("run")};
}
export function utilityOperation(call:{name:string;operation?:string}):UtilityOperation{
 return call.name==="run_tool"?"run":call.operation as UtilityOperation;
}
type Requirement={action:string;contains:string|null;revision?:number};
type Receipt={action:string|null;kind?:string;content:string};
const saved=/^Saved utility draft ([a-z][a-z0-9-]{0,31})(?: \(revision ([1-9]\d*)\))?\.(?: Test this revision before registering\.)?$/;
const requested=/^Test requested for ([a-z][a-z0-9-]{0,31}) \(revision ([1-9]\d*)\)\. Code execution is disabled; nothing ran or passed\.$/;
const execution=/^(Test result|Utility result) ([a-z][a-z0-9-]{0,31}) \(revision ([1-9]\d*)\) \(untrusted data\): ([\s\S]+)$/;
const registration=/^(Registered|Unregistered) ([a-z][a-z0-9-]{0,31}) \(revision ([1-9]\d*)\)\.$/;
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
  if(!target||(!executionEnabled&&target.operation!=="save"&&target.operation!=="review")||(executionEnabled&&target.operation==="review"))throw Error("Invalid hourly pursuit: utility operation or ID");
  if(target.operation==="save"||target.operation==="review")return r;
  if(events.slice(0,i).some(e=>{const t=utilityTarget(e);return t?.operation==="save"&&t.id===target.id;}))return r;
  const current=existing.find(x=>x.id===target.id);
  if(!current||!Number.isSafeInteger(current.revision)||current.revision!<1)throw Error("Invalid hourly pursuit: utility revision unavailable");
  return {...r,revision:current.revision};
 });
}
