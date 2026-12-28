import type {Env} from "./bindings";
import type {WebsiteAction} from "./website-projects";
import type {WebsiteReceipt} from "./website-lifecycle";

export const websiteBrowserEnabled=(env:Env)=>env.WEBSITE_BROWSER_ENABLED==="true"&&!!env.WEBSITE_BROWSER&&!!env.ARCHIVES;
export async function websiteBrowserRemaining(env:Env,now=new Date()){
 if(!websiteBrowserEnabled(env))return 0;
 const row=await env.DB.prepare("SELECT attempts FROM website_browser_budget WHERE utc_day=?").bind(now.toISOString().slice(0,10)).first<{attempts:number}>();
 return Math.max(0,6-(row?.attempts??0));
}
export const browserActions=["browse","interact"] as const;
type BrowserStep={op:"click"|"fill"|"select",target:number,value?:string};
const revision=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
const slugValid=(v:unknown):v is string=>typeof v==="string"&&v.length<=34&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)&&!v.endsWith("-draft")&&v!=="nimo-workshop";
const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v)).length;
export function browserSteps(content:unknown):BrowserStep[]{
 if(typeof content!=="string"||content.length>1800)throw Error("Provide a bounded JSON array of website actions");
 const steps:unknown=JSON.parse(content);
 if(!Array.isArray(steps)||!steps.length||steps.length>5)throw Error("Choose one to five website actions");
 return steps.map(s=>{
  if(!s||typeof s!=="object"||!["click","fill","select"].includes(s.op)||!Number.isSafeInteger(s.target)||s.target<0||s.target>127||
   (s.op==="click"?s.value!==undefined:typeof s.value!=="string"||s.value.length>250)||
   Object.keys(s).some(k=>!["op","target","value"].includes(k)))throw Error("Invalid website action");
  return s as BrowserStep;
 });
}
export async function websiteUseProof(slug:string,release:string){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(slug+"@"+release));
 return Array.from(new Uint8Array(digest).slice(0,12),b=>b.toString(16).padStart(2,"0")).join("");
}
type Control={target:number;tag:string;type:string;label:string;required?:boolean;hasValue?:boolean};
function controls(v:unknown):v is Control[]{
 return Array.isArray(v)&&v.length<=12&&v.every(c=>c&&Number.isSafeInteger(c.target)&&c.target>=0&&c.target<=127&&typeof c.tag==="string"&&typeof c.type==="string"&&typeof c.label==="string"&&c.label.length<=100&&(c.required===undefined||typeof c.required==="boolean")&&(c.hasValue===undefined||typeof c.hasValue==="boolean"));
}
function storage(v:unknown):v is Record<string,string>{
 return !!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length<=32&&Object.entries(v).every(([k,x])=>k.length<=128&&typeof x==="string"&&x.length<=4096)&&bytes(v)<=16000;
}
const boundedStrings=(v:unknown)=>Array.isArray(v)&&v.length<=8&&v.every(x=>typeof x==="string"&&x.length<=160);
export async function executeWebsiteBrowser(env:Env,call:WebsiteAction,previous:Record<string,unknown>|undefined,now:Date){
 if(!websiteBrowserEnabled(env)||!slugValid(call.slug)||!revision(call.revision))throw Error("Website browser unavailable");
 const project=await env.DB.prepare("SELECT revision,release_revision FROM website_lifecycle WHERE slug=?").bind(call.slug).first<{revision:string;release_revision:string|null}>();
 if(!project||project.revision!==call.revision||!revision(project.release_revision))throw Error("Open a current project with a committed release first");
 const release=project.release_revision,proof=await websiteUseProof(call.slug,release);
 const steps=call.operation==="interact"?browserSteps(call.content):[];
 // Never let a stale observation select a different release or a different site's controls.
 const expected=steps.length&&previous?.releaseProof===proof&&controls(previous.controls)?previous.controls:[];
 if(steps.some(s=>!expected.some(c=>c.target===s.target)))throw Error("Open the released website and choose a displayed control first");
 // Charge a full attempt before launching, even on failures; <=6 bounded sessions/day.
 const day=now.toISOString().slice(0,10);
 const reserved=await env.DB.prepare("INSERT INTO website_browser_budget (utc_day,attempts) VALUES (?,1) ON CONFLICT(utc_day) DO UPDATE SET attempts=attempts+1 WHERE attempts<6").bind(day).run();
 if(reserved.meta.changes!==1)return {result:{status:"budget_exhausted",notice:"Private browser daily limit reached; return another day or edit source."},receipt:null};
 const prior=await env.DB.prepare("SELECT storage_json FROM website_browser_state WHERE slug=?").bind(call.slug).first<{storage_json:string}>();
 const stored=prior?JSON.parse(prior.storage_json):{};
 if(!storage(stored))throw Error("Invalid prior browser storage");
 let result:Record<string,unknown>;
 try{
  const response=await env.WEBSITE_BROWSER!.fetch("https://website-browser.internal/use",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({slug:call.slug,release,steps,expected,storage:stored}),signal:AbortSignal.timeout(45000)});
  if(!response.ok)throw Error("Browser request failed");
  if(Number(response.headers.get("Content-Length")??0)>24000)throw Error("Oversized browser response");
  const raw=await response.text();if(raw.length>24000)throw Error("Oversized browser response");
  result=JSON.parse(raw);
 }catch{return {result:{status:"browser_unavailable",notice:"Browser did not return a verified result; no use or test was recorded."},receipt:null};}
 if(result.slug!==call.slug||result.release!==release||result.observed!==true||!controls(result.controls)||!storage(result.storage)||
  typeof result.text!=="string"||result.text.length>900||!boundedStrings(result.errors)||!Number.isSafeInteger(result.completed)||
  Number(result.completed)<0||Number(result.completed)>steps.length)
  return {result:{status:"browser_unconfirmed",notice:"No verified browser outcome."},receipt:null};
 const completed=Number(result.completed);
 const preview:Record<string,unknown>={status:completed<steps.length?"interaction_incomplete":"observed",releaseProof:proof,
  text:result.text,controls:result.controls,errors:result.errors,completed,storageKeys:Object.keys(result.storage).length,storageChanged:JSON.stringify(result.storage)!==JSON.stringify(stored),
  notice:"Fresh page each call; only localStorage persists. Fill and submit together; reopen to verify saved data. Not proof of live deployment."};
 // Preserve enough controls/errors to choose a next action inside the existing archive limit.
 while(bytes(preview)>2300){
  if((preview.text as string).length>250){
   const text=preview.text as string,center=Math.floor(text.length/2);
   preview.text=text.slice(0,center-52)+" … "+text.slice(center+51);
  }
  else if((preview.controls as Control[]).length>0)(preview.controls as Control[]).pop();
  else if((preview.errors as string[]).length>0)(preview.errors as string[]).pop();
  else throw Error("Browser preview too large");
 }
 const diagnostics=result.errors as string[];
 const assetIssue=diagnostics.find(e=>/^(?:Missing release asset|Release asset could not be loaded): (?:[a-zA-Z0-9_-]+\/){0,3}[a-zA-Z0-9_-]+\.(?:html|css|js|json|svg|txt|md)$/.test(e));
 const issue=assetIssue?.slice(0,100)??(diagnostics.length?"Browser reported an error; reopen to investigate.":null);
 const action=steps.length===0?"WEBSITE_OPENED":completed===steps.length?"WEBSITE_INTERACTED":null;
 const update=env.DB.prepare("INSERT INTO website_browser_state(slug,storage_json,release_revision,opens,interactions,last_issue,last_used_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(slug) DO UPDATE SET storage_json=excluded.storage_json,release_revision=excluded.release_revision,opens=opens+excluded.opens,interactions=interactions+excluded.interactions,last_issue=excluded.last_issue,last_used_at=excluded.last_used_at").
  bind(call.slug,JSON.stringify(result.storage),release,steps.length===0?1:0,action==="WEBSITE_INTERACTED"?1:0,issue,now.toISOString());
 let receipt:WebsiteReceipt|null=null;
 if(action){
  const message="Website browser "+action+" release proof "+proof+".";
  // Retain only the bounded observed behaviour, never storage values, for
  // completion assessment. The receipt itself is not a functional test.
  const evidence=env.PROJECT_COMPLETION_REVIEW_ENABLED==="true"?[env.DB.prepare(
   "INSERT INTO project_browser_evidence(event_id,slug,release_revision,observation_json) VALUES(last_insert_rowid(),?,?,?)")
    .bind(call.slug,release,JSON.stringify({text:String(preview.text).slice(0,240),errors:diagnostics.slice(0,3).map(e=>e.slice(0,100)),
     completed,storageChanged:preview.storageChanged,storageKeys:preview.storageKeys,stepCount:steps.length}))]:[];
  const rows=await env.DB.batch([update,env.DB.prepare("INSERT INTO events(kind,content,action) VALUES(?,?,?)").bind("tool",message,action),...evidence]);
  const id=rows[1].meta.last_row_id;if(!Number.isSafeInteger(id)||id<=0)throw Error("Browser receipt not confirmed");
  receipt={event:action,message,id};
 }else await update.run();
 return {result:preview,receipt};
}
