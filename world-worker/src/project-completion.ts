import type {Project} from "./projects";

// A receipt proves that an event occurred, not that it meets an objective.
// Notes, project status updates, travel, retrieval and assertions aren't proof.
const evidenceActions=new Set([
 "PURCHASE_OK","PLANT_SEED_OK","WATER_PLOT_OK","HARVEST_CROP_OK","SELL_ITEM_OK","PICK_OK","EAT_OK","INSPECT_OK",
 "WRITE_OK","WRITE_JOURNAL","SKETCH_STARTED","SKETCH_DRAWN","SKETCH_FINISHED","GALLERY_ARTWORK_HUNG","ARTWORK_INSPECTED",
 "FLOWERS_PICKED","FLOWER_SEED_PLANTED","WILDFLOWER_PATCH_MOVED","WILDFLOWER_PATCH_CLEARED",
 "TERMINAL_DRAFT_SAVED","WEBSITE_DRAFT_SAVED","WEBSITE_REVIEWED","WEBSITE_VALIDATED","WEBSITE_RELEASE_COMMITTED",
 "WEBSITE_OPENED","WEBSITE_INTERACTED","CREATED_TOOL_TEST_REQUESTED","CREATED_TOOL_OK"
]);
type Candidate={id:number;kind:string;action:string|null;content:string;created_at:string};
function eligible(e:Candidate){
 return Number.isSafeInteger(e.id)&&e.id>0&&evidenceActions.has(e.action??"")&&
 (e.action==="WRITE_JOURNAL"?e.kind==="thought":e.kind==="tool")&&
 (e.action!=="SKETCH_FINISHED"||/^Finished drawing #\d+$/i.test(e.content));
}
const candidateLimit=8;
const clean=(v:unknown,max:number)=>typeof v==="string"?v.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,max):"";
export function candidateEvidenceIds(claim:string,history:readonly Candidate[]){
 // Explicitly named older outcomes are re-read by primary key at review time.
 const explicit=[...claim.matchAll(/\bevent:([1-9]\d*)\b/gi)].slice(0, candidateLimit).map(m=>Number(m[1])).filter(Number.isSafeInteger);
 return [...new Set([...explicit,...history.filter(eligible).map(e=>e.id)])].slice(0,candidateLimit);
}
type Submission={id:number;project_id:number;project_status:"active"|"paused";pending_note:string;pending_step:string;claim:string;evidence_ids:string;submitted_at:string};
type ReviewRow=Submission&{title:string;objective:string;created_at:string};
export type ReviewEvidence={ref:string;action:string;at:string;content:string;website?:{slug:string;revision:string};browser?:unknown};
export type ProjectReview={id:number;projectId:number;objective:string;title:string;projectCreatedAt:string;claim:string;events:ReviewEvidence[]};

export async function submitProjectCompletion(db:D1Database,id:number,progressNote:string,history:readonly Candidate[]){
 if(!Number.isSafeInteger(id)||id<1)throw Error("Invalid project ID");
 const p=await db.prepare("SELECT id,status,next_step,progress_note FROM nimo_projects WHERE id=?").bind(id).first<Pick<Project,"id"|"status"|"next_step"|"progress_note">>();
 if(!p||!(p.status==="active"||p.status==="paused"))throw Error("Project not editable");
 const pending=await db.prepare("SELECT id,pending_note,pending_step,project_status FROM project_completion_reviews WHERE project_id=? AND status='pending'").bind(id).first<Submission>();
 if(pending&&pending.pending_note===p.progress_note&&pending.pending_step===p.next_step&&pending.project_status===p.status)
  return {action:"PROJECT_UNCHANGED",text:"Project #"+id+" already awaits completion review; it remains open."};
 const claim=clean(progressNote,500);
 const ids=candidateEvidenceIds(claim,history);
 // Preserve the author's next step. A review changes neither the original
 // objective nor the future plan on a negative/uncertain decision.
 const marker="Completion review pending; this project remains open.";
 const statements=[
  ...(pending?[db.prepare("UPDATE project_completion_reviews SET status='cancelled' WHERE id=? AND status='pending'").bind(pending.id)]:[]),
  db.prepare("INSERT INTO project_completion_reviews(project_id,status,project_status,pending_note,pending_step,claim,evidence_ids) VALUES (?,'pending',?,?,?,?,?)")
   .bind(id,p.status,marker,p.next_step,claim,JSON.stringify(ids)),
  db.prepare("UPDATE nimo_projects SET progress_note=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status=?").bind(marker,id,p.status)
 ];
 await db.batch(statements);
 return {action:"PROJECT_COMPLETION_REQUESTED",text:"Project #"+id+" submitted for evidence review; it remains open."};
}
export function cancelProjectReview(db:D1Database,id:number){
 return db.prepare("UPDATE project_completion_reviews SET status='cancelled' WHERE project_id=? AND status='pending'").bind(id);
}

export async function pendingProjectReview(db:D1Database):Promise<ProjectReview|null>{
 // At most one submission per already scheduled planner call. The partial
 // unique index limits unfinished submissions, and event IDs use PK probes.
 const row=await db.prepare(`SELECT r.*,p.title,p.objective,p.created_at FROM project_completion_reviews r
 JOIN nimo_projects p ON p.id=r.project_id WHERE r.status='pending'
 AND p.status=r.project_status AND p.progress_note=r.pending_note AND p.next_step=r.pending_step
 ORDER BY r.id LIMIT 1`).first<ReviewRow>();
 if(!row)return null;
 const ids:unknown=JSON.parse(row.evidence_ids);
 if(!Array.isArray(ids)||ids.length>candidateLimit||!ids.every(v=>Number.isSafeInteger(v)&&v>0))throw Error("Invalid stored project evidence IDs");
 const {results}=await db.prepare(`SELECT e.id,e.kind,e.action,e.content,e.created_at,w.slug,w.revision,b.slug AS browser_slug,b.release_revision,b.observation_json
 FROM events e LEFT JOIN website_receipt_identity w ON w.event_id=e.id
 LEFT JOIN project_browser_evidence b ON b.event_id=e.id WHERE e.id IN (SELECT value FROM json_each(?)) ORDER BY e.id`)
 .bind(JSON.stringify(ids)).all<Candidate&{slug:string|null;revision:string|null;browser_slug:string|null;release_revision:string|null;observation_json:string|null}>();
 const events=results.filter(eligible).map(e=>{
  const browser=e.observation_json?JSON.parse(e.observation_json):undefined;
  return {ref:"event:"+e.id,action:e.action!,at:e.created_at,content:clean(e.content,140),
   ...(e.slug&&e.revision?{website:{slug:e.slug,revision:e.revision}}:e.browser_slug&&e.release_revision?{website:{slug:e.browser_slug,revision:e.release_revision}}:{}),
   ...(browser?{browser}: {})};
 });
 return {id:row.id,projectId:row.project_id,objective:row.objective,title:row.title,projectCreatedAt:row.created_at,claim:row.claim,events};
}
export async function recentProjectReviewFeedback(db:D1Database){
 const {results}=await db.prepare(`SELECT project_id,status,resolution_json FROM project_completion_reviews
 WHERE resolved_at IS NOT NULL ORDER BY resolved_at DESC,id DESC LIMIT 2`).all<{project_id:number;status:string;resolution_json:string}>();
 return results.map(r=>({projectId:r.project_id,status:r.status,reason:clean(JSON.parse(r.resolution_json).reason,180)}));
}

export type Verdict={submissionId:number;status:"completed"|"needs_evidence"|"revise";refs:string[];reason:string};
// Only references that the runtime actually supplied can be cited. Semantic
// sufficiency is a model judgement; never let a missing verdict mean success.
export function validateProjectVerdict(value:unknown,review:ProjectReview,allowedStateRefs:readonly string[]):Verdict|null{
 if(!value||typeof value!=="object")return null;
 const v=value as Partial<Verdict>;
 const refs=new Set([...review.events.map(e=>e.ref),...allowedStateRefs]);
 if(v.submissionId!==review.id||!["completed","needs_evidence","revise"].includes(v.status??"")||
  !Array.isArray(v.refs)||v.refs.length>5||new Set(v.refs).size!==v.refs.length||
  !v.refs.every(ref=>typeof ref==="string"&&refs.has(ref))||
  typeof v.reason!=="string"||!v.reason.trim()||v.reason.length>240||
  (v.status==="completed"&&v.refs.length===0))return null;
 return {submissionId:v.submissionId,status:v.status!,refs:v.refs,reason:clean(v.reason,240)};
}
// These are references into the actual post-compaction planner context, not
// model-generated facts or extra D1 scans. A reviewer must cite specific values.
export function projectStateRefs(context:Record<string,unknown>){
 const refs:string[]=[];
 const garden=context.garden as Record<string,unknown>|undefined;
 if(typeof garden?.coins==="number")refs.push("state:coins");
 if(typeof context.fullness==="number")refs.push("state:fullness");
 if(Array.isArray(garden?.inventory))refs.push("state:inventory");
 if(Array.isArray(garden?.plots))refs.push("state:plots");
 if(context.wildflowers&&typeof context.wildflowers==="object")refs.push("state:wildflowers");
 if(context.sketchbook&&typeof context.sketchbook==="object")refs.push("state:sketchbook");
 if(Array.isArray(context.oracle))refs.push("state:oracle");
 if(context.websites&&typeof context.websites==="object")refs.push("state:websites");
 return refs;
}

export async function commitProjectVerdict(db:D1Database,review:ProjectReview,verdict:Verdict,lease:string,now:Date){
 if(verdict.submissionId!==review.id)return false;
 const key=crypto.randomUUID(),at=now.toISOString(),done=verdict.status==="completed";
 // Unique resolution token binds every statement in this atomic D1 batch.
 // A stale lease, edited project, duplicate response, or cancelled review can
 // neither close a project nor emit a success event.
 const claim=db.prepare(`UPDATE project_completion_reviews SET status=?,resolution_json=?,resolution_key=?,resolved_at=?
 WHERE id=? AND project_id=? AND status='pending'
 AND EXISTS(SELECT 1 FROM nimo_projects p WHERE p.id=project_id AND p.status=project_status
 AND p.progress_note=pending_note AND p.next_step=pending_step)
 AND EXISTS(SELECT 1 FROM world WHERE id=1 AND next_tick=?)`)
 .bind(verdict.status,JSON.stringify({...verdict,events:review.events.filter(e=>verdict.refs.includes(e.ref))}),key,at,review.id,review.projectId,lease);
 const note=done?"Completion verified against the original objective.":verdict.status==="revise"?
 "Completion not established; review found the objective may need reconsideration.":"Completion not established; more evidence is needed.";
 const update=db.prepare(`UPDATE nimo_projects SET progress_note=?,updated_at=?,status=CASE WHEN ? THEN 'completed' ELSE status END,
 completed_at=CASE WHEN ? THEN ? ELSE completed_at END,next_step=CASE WHEN ? THEN '' ELSE next_step END
 WHERE id=? AND EXISTS(SELECT 1 FROM project_completion_reviews WHERE id=? AND resolution_key=?)`)
 .bind(note,at,done?1:0,done?1:0,at,done?1:0,review.projectId,review.id,key);
 const journal=db.prepare(`INSERT INTO events(kind,content,action) SELECT 'tool',?,? WHERE EXISTS
 (SELECT 1 FROM project_completion_reviews WHERE id=? AND resolution_key=?)`)
 .bind("Project #"+review.projectId+": "+note,done?"PROJECT_COMPLETION_VERIFIED":"PROJECT_COMPLETION_NOT_ESTABLISHED",review.id,key);
 const result=await db.batch([claim,update,journal]);
 return result[0].meta.changes===1;
}
