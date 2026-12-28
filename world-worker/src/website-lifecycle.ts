import type {Env} from "./bindings";
import {prepareArtifactProfile,websiteMemoryEnabled,websiteStableGoalsEnabled,type ArtifactProfile,type WebsiteRecall} from "./memory/website-artifacts";
import {websiteBrowserEnabled,websiteBrowserRemaining,websiteUseProof} from "./website-browser";

type Stage="empty"|"draft_saved"|"reviewed"|"validated"|"release_committed";
type Row={slug:string;revision:string;stage:Stage;release_revision:string|null;released_draft_revision:string|null;updated_at:string};
const validSlug=(v:unknown):v is string=>typeof v==="string"&&v.length<=34&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)&&v!=="nimo-workshop"&&!v.endsWith("-draft");
const validRevision=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
export const websiteLifecycleEnabled=(env:Env)=>env.WEBSITE_LIFECYCLE_ENABLED==="true"&&env.WEBSITE_PROJECTS_ENABLED==="true"&&env.TERMINAL_ENABLED==="true"&&!!env.WORKSHOP_WRITER&&!!env.ARCHIVES;
// Public journal sees only an opaque proof reference, not private slug/revision/source.
async function proofRef(slug:string,revision:string){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(slug+"@"+revision));
 return Array.from(new Uint8Array(digest).slice(0,12),b=>b.toString(16).padStart(2,"0")).join("");
}
function nextActions(stage:Stage,publishing:boolean){
 // The digest describes how to reopen the workspace and its next useful
 // milestones; the actual Terminal interaction provides the precise menu.
 if(stage==="empty")return ["inspect","edit","import"];
 if(stage==="release_committed")return ["inspect","edit",...(publishing?["unpublish"]:[])];
 return ["inspect",...(stage==="draft_saved"?["review"]:["read","edit"]),...(publishing?["publish"]:[])];
}
export async function websitePlannerCard(env:Env,now=new Date(),recalled:readonly WebsiteRecall[]=[]){
 if(!websiteLifecycleEnabled(env))return undefined;
 const browser=websiteBrowserEnabled(env);
 const select=browser?"SELECT l.*,b.opens,b.interactions,b.last_used_at,b.last_issue FROM website_lifecycle l LEFT JOIN website_browser_state b ON b.slug=l.slug":"SELECT l.* FROM website_lifecycle l";
 const order=" ORDER BY CASE WHEN l.stage='release_committed' THEN 1 ELSE 0 END,l.updated_at DESC,l.slug LIMIT 5";
 type CardRow=Row&{opens?:number|null;interactions?:number|null;last_used_at?:string|null;last_issue?:string|null};
 const relevant=websiteMemoryEnabled(env)?recalled.slice(0,3):[];
 const {results:recent}=await env.DB.prepare(select+order).all<CardRow>();
 // Primary-key lookups for recalled sites missing from the recent card. These
 // replace recent entries and never expand the planner's five-site limit.
 const missing=relevant.filter(r=>!recent.some(x=>x.slug===r.id));
 const extra=missing.length?(await env.DB.prepare(select+" WHERE l.slug IN (SELECT value FROM json_each(?))").bind(JSON.stringify(missing.map(x=>x.id))).all<CardRow>()).results:[];
 const all=[...recent,...extra];
 const results=[...relevant.flatMap(r=>all.filter(x=>x.slug===r.id)),...recent.filter(x=>!relevant.some(r=>r.id===x.slug))].slice(0,5);
 const remaining=browser?await websiteBrowserRemaining(env,now):0;
 const publishing=env.WEBSITE_PUBLISH_ENABLED==="true";
 return {location:"terminal_001",publishing,...(websiteStableGoalsEnabled(env)?{stableGoals:true as const}:{}),...(browser?{browser:{remaining,mode:"private_release_browser"}}:{}),existing:await Promise.all(results.map(async row=>({
  id:row.slug,revision:row.revision,stage:row.stage,proof:await proofRef(row.slug,row.revision),
  nextActions:[...nextActions(row.stage,publishing),...(remaining>0&&row.release_revision?["browse"]:[])],updatedAt:row.updated_at,
  ...(browser&&row.release_revision?{releaseProof:await websiteUseProof(row.slug,row.release_revision),opens:row.opens??0,uses:row.interactions??0,lastUsed:row.last_used_at??null,...(row.last_issue?{lastIssue:row.last_issue}:{})}:{}),
  hasPriorRelease:!!row.release_revision,
  ...(()=>{const m=relevant.find(x=>x.id===row.slug);return m?{...(m.purpose?{purpose:m.purpose}:{}),...(m.relatedProjectId!==undefined?{relatedProjectId:m.relatedProjectId}:{})}:{};})(),
 })))};
}
export type WebsiteCard=NonNullable<Awaited<ReturnType<typeof websitePlannerCard>>>;
export type WebsiteReceipt={event:string;message:string;id:number};
// Only accept confirmed, operation-specific responses; no source or model assertions.
export async function recordWebsiteMilestone(env:Env,op:string,slug:unknown,result:Record<string,unknown>,now:Date,profile?:ArtifactProfile):Promise<WebsiteReceipt|null>{
 if(!websiteLifecycleEnabled(env)||!["inspect","create","save_draft","write","delete","import","review","validate","publish","unpublish"].includes(op))return null;
 if(!validSlug(slug)||result.slug!==slug)throw Error("Unconfirmed website identity");
 const revision=op==="publish"||op==="unpublish"?result.draftRevision:result.revision;
 if(!validRevision(revision))throw Error("Unconfirmed private website revision");
 const previous=await env.DB.prepare("SELECT * FROM website_lifecycle WHERE slug=?").bind(slug).first<Row>();
 let stage:Stage=previous?.revision===revision?previous.stage:"draft_saved";
 let release=previous?.release_revision??null,released=previous?.released_draft_revision??null,event:string|null=null;
 if(op==="inspect"&&result.status==="ok"){
   if(typeof result.hasIndex!=="boolean")throw Error("Unconfirmed website inventory");
   if(previous?.revision!==revision)stage=result.hasIndex?"draft_saved":"empty";
 }else if(["create","save_draft","write","delete","import"].includes(op)&&result.status==="saved"){
   if(typeof result.hasIndex!=="boolean")throw Error("Unconfirmed website inventory");
   if(previous?.revision!==revision)stage=result.hasIndex?"draft_saved":"empty";
   if(result.hasIndex&&previous?.revision!==revision)event="WEBSITE_DRAFT_SAVED";
 }else if(op==="review"&&result.status==="reviewed"&&result.check==="static_entrypoint_only"){
   if(!Array.isArray(result.issues)||typeof result.hasIndex!=="boolean")throw Error("Unconfirmed website review");
   if(result.issues.length===0&&result.hasIndex&&stage!=="release_committed"&&stage!=="validated"&&stage!=="reviewed"){stage="reviewed";event="WEBSITE_REVIEWED";}
   else if(!result.hasIndex)stage="empty";
 }else if(op==="validate"&&result.status==="validated"&&result.check==="selected_files_readable_nonempty_entrypoint"){
   if(stage!=="validated"&&stage!=="release_committed"){stage="validated";event="WEBSITE_VALIDATED";}
 }else if(op==="publish"&&result.status==="release_committed"&&validRevision(result.revision)&&result.deploymentVerified===false){
   stage="release_committed";if(release!==result.revision||released!==revision)event="WEBSITE_RELEASE_COMMITTED";
   release=result.revision;released=revision;
 }else if(op==="unpublish"&&result.status==="removal_committed"){
   stage=result.hasIndex?"draft_saved":"empty";release=null;released=null;
 }else throw Error("Unconfirmed website operation");
 const update=env.DB.prepare("INSERT INTO website_lifecycle(slug,revision,stage,release_revision,released_draft_revision,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(slug) DO UPDATE SET revision=excluded.revision,stage=excluded.stage,release_revision=excluded.release_revision,released_draft_revision=excluded.released_draft_revision,updated_at=excluded.updated_at")
   .bind(slug,revision,stage,release,released,now.toISOString());
 const profiles=websiteMemoryEnabled(env)&&(!previous||profile!==undefined)?await prepareArtifactProfile(env.DB,slug,profile??{}):[];
 // Remember observed draft existence even if the entrypoint is deleted later.
 const stable=websiteStableGoalsEnabled(env);
 const newDraftCandidate=stable&&stage!=="empty"&&(!previous||previous.stage==="empty");
 const firstDraft=newDraftCandidate&&!(await env.DB.prepare("SELECT slug FROM website_draft_seen WHERE slug=?").bind(slug).first());
 const draftSeen=newDraftCandidate?[env.DB.prepare("INSERT OR IGNORE INTO website_draft_seen(slug) VALUES(?)").bind(slug)]:[];
 if(!event){
   if(profiles.length||draftSeen.length)await env.DB.batch([update,...draftSeen,...profiles]);else await update.run();
   return null;
 }
 const message="Website milestone "+event+" proof "+await proofRef(slug,revision)+".";
 // The stable identity is private and committed with the journal receipt.
 // Keep last_insert_rowid() immediately after the event insert.
 const eventInsert=env.DB.prepare("INSERT INTO events(kind,content,action) VALUES(?,?,?)").bind("tool",message,event);
 const identity=stable?[env.DB.prepare("INSERT INTO website_receipt_identity(event_id,slug,revision,first_draft) VALUES(last_insert_rowid(),?,?,?)")
   .bind(slug,revision,event==="WEBSITE_DRAFT_SAVED"&&firstDraft?1:0)]:[];
 const results=await env.DB.batch([update,eventInsert,...identity,...draftSeen,...profiles]);
 const id=results[1].meta.last_row_id;
 if(!Number.isSafeInteger(id)||id<=0)throw Error("Website receipt not confirmed");
 return {event,message,id};
}
