import type {Env} from "./bindings";
import {websiteLifecycleEnabled} from "./website-lifecycle";
import {browserSteps,websiteBrowserEnabled,websiteBrowserRemaining,websiteUseProof} from "./website-browser";
import type {WebsiteAction} from "./website-projects";

type Stage="empty"|"draft_saved"|"reviewed"|"validated"|"release_committed";
type Row={slug:string;revision:string;files_json:string;next_offset:number|null;review_attempted:number;review_issues:number;needs_refresh:number;result_key:string|null;stage:Stage|null;current_revision:string|null;release_revision:string|null};
export type WebsiteChoice="review"|"read"|"edit"|"delete"|"import"|"publish"|"unpublish"|"refresh"|"more_files"|"exit"|"browse"|"interact";
export type WebsiteInteraction={slug:string;revision:string;stage:Stage;files:string[];nextOffset:number|null;reviewAttempted:boolean;reviewIssues:boolean;needsRefresh:boolean;choices:WebsiteChoice[];result?:Record<string,unknown>};
export const websiteBrowseOperations=["list","legacy","create","inspect"] as const;
const fileName=(v:unknown):v is string=>typeof v==="string"&&v.length<=100&&/^([a-zA-Z0-9_-]+\/){0,3}[a-zA-Z0-9_-]+\.(html|css|js|json|svg|txt|md)$/.test(v);
const fileNames=(files:unknown):string[]=>Array.isArray(files)?[...new Set(files.map(f=>typeof f==="string"?f:f?.name).filter(fileName))].slice(0,32):[];
const offset=(v:unknown):number|null=>Number.isSafeInteger(v)&&Number(v)>0?Number(v):null;
const validDate=(s:unknown):s is string=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s);
const readRow=(env:Env)=>env.DB.prepare("SELECT s.*,l.stage,l.revision AS current_revision,l.release_revision FROM website_interaction s LEFT JOIN website_lifecycle l ON l.slug=s.slug WHERE s.id=1").first<Row>();
export async function knownWebsite(env:Env,slug:string){
 return !!await env.DB.prepare("SELECT slug FROM website_lifecycle WHERE slug=?").bind(slug).first();
}
export async function closeWebsiteInteraction(env:Env){
 await env.DB.prepare("DELETE FROM website_interaction WHERE id=1").run();
}
async function saveInteraction(env:Env,slug:string,revision:string,files:string[],nextOffset:number|null,reviewAttempted:boolean,reviewIssues:boolean,needsRefresh:boolean,resultKey:string|null,now:Date){
 await env.DB.prepare("INSERT INTO website_interaction(id,slug,revision,files_json,next_offset,review_attempted,review_issues,needs_refresh,result_key,updated_at) VALUES(1,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug,revision=excluded.revision,files_json=excluded.files_json,next_offset=excluded.next_offset,review_attempted=excluded.review_attempted,review_issues=excluded.review_issues,needs_refresh=excluded.needs_refresh,result_key=excluded.result_key,updated_at=excluded.updated_at")
  .bind(slug,revision,JSON.stringify(fileNames(files)),nextOffset,Number(reviewAttempted),Number(reviewIssues),Number(needsRefresh),resultKey,now.toISOString()).run();
}
export async function openWebsiteInteraction(env:Env,slug:string,revision:string,files:string[],now:Date){
 await saveInteraction(env,slug,revision,files,null,false,false,false,null,now);
}
export function nextWebsiteChoices(stage:Stage,files:string[],publishing:boolean,reviewAttempted:boolean,reviewIssues:boolean,needsRefresh:boolean,nextOffset:number|null):WebsiteChoice[]{
 if(needsRefresh)return ["refresh","exit"];
 const choices:WebsiteChoice[]=[];
 if(stage==="draft_saved"&&!reviewAttempted){choices.push("review");}
 else {
  if(files.length)choices.push("read");
  choices.push("edit");
  // Delete is a deliberate edit, never a default follow-up.
  if(files.some(f=>f!=="index.html"))choices.push("delete");
 }
 if(stage==="empty")choices.push("import");
 if(nextOffset!==null)choices.push("more_files");
 if(publishing&&files.includes("index.html")&&!reviewIssues&&stage!=="release_committed")choices.push("publish");
 if(publishing&&stage==="release_committed")choices.push("unpublish");
 choices.push("exit");return choices;
}
export async function websiteInteraction(env:Env,now=new Date()):Promise<WebsiteInteraction|undefined>{
 if(!websiteLifecycleEnabled(env))return undefined;
 const row=await readRow(env);if(!row)return undefined;
 const files=fileNames(JSON.parse(row.files_json));const stage=row.stage??"empty";
 const needsRefresh=!!row.needs_refresh||row.current_revision!==row.revision;
 const reviewAttempted=!!row.review_attempted,reviewIssues=!!row.review_issues;
 const choices=nextWebsiteChoices(stage,files,env.WEBSITE_PUBLISH_ENABLED==="true",reviewAttempted,reviewIssues,needsRefresh,row.next_offset);
 let result:Record<string,unknown>|undefined;
 if(row.result_key)try{
  const obj=await env.ARCHIVES?.get(row.result_key);
  if(obj&&obj.size<=2400)result=await obj.json<Record<string,unknown>>();
 }catch{/* A missing private preview cannot invent progress. */}
 if(!needsRefresh&&row.release_revision&&websiteBrowserEnabled(env)&&await websiteBrowserRemaining(env,now)>0){
  choices.splice(0,0,"browse");
  if(result?.releaseProof===await websiteUseProof(row.slug,row.release_revision)&&Array.isArray(result.controls)&&result.controls.length)choices.splice(1,0,"interact");
 }
 return {slug:row.slug,revision:row.revision,stage,files,nextOffset:row.next_offset,needsRefresh,reviewAttempted,reviewIssues,choices,...(result?{result}:{})};
}
// The menu is derived from persistent, verified revisions. No model assertion
// can reopen a session or alter its selected project. Results stay private.
export async function advanceWebsiteInteraction(env:Env,call:WebsiteAction,result:Record<string,unknown>,key:string,now:Date,success:boolean){
 if(!websiteLifecycleEnabled(env)||!call.slug)return;
 const old=await readRow(env);
 if(!success){
  if(old?.slug===call.slug)await saveInteraction(env,old.slug,old.revision,fileNames(JSON.parse(old.files_json)),old.next_offset,!!old.review_attempted,!!old.review_issues,true,key,now);
  return;
 }
 if(result.status==="release_check_failed"&&["publish","validate"].includes(call.operation)){
  if(old?.slug===call.slug&&old.revision===result.revision)
   await saveInteraction(env,old.slug,old.revision,fileNames(JSON.parse(old.files_json)),old.next_offset,true,false,false,key,now);
  return;
 }
 if(call.operation==="publish"){if(old?.slug===call.slug)await closeWebsiteInteraction(env);return;}
 const revision=call.operation==="unpublish"?result.draftRevision:result.revision;
 if(typeof revision!=="string"||!/^[a-f0-9]{40}$/.test(revision))return;
 let files=old?.slug===call.slug?fileNames(JSON.parse(old.files_json)):[],nextOffset=old?.slug===call.slug?old.next_offset:null;
 let reviewed=old?.slug===call.slug&&old.revision===revision&&!!old.review_attempted,issues=reviewed&&!!old?.review_issues,refresh=false;
 if(call.operation==="inspect"){
  files=fileNames(call.offset&&old?.slug===call.slug&&old.revision===revision?[...files,...fileNames(result.files)]:result.files);
  nextOffset=offset(result.nextOffset);
 }else if(call.operation==="create"){files=["README.md"];nextOffset=null;}
 else if(call.operation==="write"){files=fileNames([...files,call.file]);reviewed=false;issues=false;}
 else if(call.operation==="delete"){files=files.filter(f=>f!==call.file);reviewed=false;issues=false;}
 else if(call.operation==="import"){refresh=true;reviewed=false;issues=false;}
 else if(call.operation==="review"){reviewed=true;issues=!Array.isArray(result.issues)||result.issues.length>0||result.hasIndex!==true;}
 else if(call.operation==="read"||call.operation==="validate"||call.operation==="unpublish"){
  if(!old||old.slug!==call.slug)return;
 }else return;
 await saveInteraction(env,call.slug,revision,files,nextOffset,reviewed,issues,refresh,key,now);
}
export function websiteStepTool(session:WebsiteInteraction,raw:unknown):WebsiteAction{
 const v=raw as {choice?:unknown;file?:unknown;content?:unknown;offset?:unknown;date?:unknown;files?:unknown};
 if(!v||typeof v.choice!=="string"||!session.choices.includes(v.choice as WebsiteChoice))throw Error("Choose one offered website step");
 const choice=v.choice as WebsiteChoice;
 const action:WebsiteAction={name:"manage_website",operation:choice==="edit"?"write":choice==="refresh"||choice==="more_files"?"inspect":choice,slug:session.slug,revision:session.revision,file:null,content:null,offset:null,date:null,files:null};
 if(choice==="read"||choice==="delete"){
  if(typeof v.file!=="string"||!session.files.includes(v.file)||choice==="delete"&&v.file==="index.html")throw Error("Choose an offered file");
  action.file=v.file;
  if(choice==="read"){
   if(v.offset!==null&&v.offset!==undefined&&(!Number.isSafeInteger(v.offset)||Number(v.offset)<0))throw Error("Invalid file offset");
   action.offset=typeof v.offset==="number"?v.offset:0;
  }
 }
 if(choice==="interact"){browserSteps(v.content);action.content=v.content as string;}
 if(choice==="edit"){
  if(!fileName(v.file)||typeof v.content!=="string"||v.content.length>7000)throw Error("Provide a safe filename and bounded source");
  action.file=v.file;action.content=v.content;
 }
 if(choice==="import"){if(!validDate(v.date))throw Error("Choose a dated draft");action.date=v.date;}
 if(choice==="more_files")action.offset=session.nextOffset;
 if(choice==="publish"){
  if(!Array.isArray(v.files)||!v.files.includes("index.html")||v.files.length>32||new Set(v.files).size!==v.files.length||v.files.some(f=>!session.files.includes(f)))throw Error("Select release files including index.html");
  action.files=v.files;
 }
 return action;
}
// Executor gate, independent of the response schema. Ordinary website browsing
// cannot skip the modal. A current revision or explicitly offered refresh is mandatory.
export function assertWebsiteStep(session:WebsiteInteraction|undefined,action:WebsiteAction,lifecycle:boolean){
 if(!lifecycle){if(action.operation==="exit")throw Error("Website interaction unavailable");return;}
 if(!session){
  if(!(websiteBrowseOperations as readonly string[]).includes(action.operation))throw Error("Open the existing website first");
  return;
 }
 if(action.slug!==session.slug||action.revision!==session.revision)throw Error("Wrong website revision");
 const choice=action.operation==="write"?"edit":action.operation==="inspect"?(action.offset===session.nextOffset&&action.offset!==null?"more_files":"refresh"):action.operation;
 const expected=websiteStepTool(session,{choice,file:action.file,content:action.content,date:action.date,offset:action.offset,files:action.files});
 if(Object.keys(expected).some(k=>JSON.stringify(expected[k as keyof WebsiteAction])!==JSON.stringify(action[k as keyof WebsiteAction])))throw Error("Website step arguments do not match the offered interaction");
}
