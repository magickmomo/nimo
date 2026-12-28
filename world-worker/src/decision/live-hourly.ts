import {websitePlannerCard,websiteLifecycleEnabled} from "../website-lifecycle";
import {artifactFocus,recallWebsiteArtifacts,websiteStableGoalsEnabled} from "../memory/website-artifacts";
import {utilityPlannerCard} from "../created-tools";
import {documentsEnabled,documentText} from "../workspace/document-policy";
import type {Env} from "../bindings";
import type {HourlyIntentionView} from "../../../shared/world-model/hourly-intention";
import type {WorldState} from "../world/read-world";
import {recallActionOutcomes,type OutcomeRecallContext} from "../memory";
import {budgetFetch,BudgetBlocked,EMBER_MODEL} from "../api-budget";
import type {EntityRef} from "./entity-identity";
import {pendingProjectReview,recentProjectReviewFeedback,projectStateRefs,validateProjectVerdict,commitProjectVerdict,type ProjectReview} from "../project-completion";
import {withReceiptEntities} from "./receipt-identity-store";
import {HOUR_MS,bindSelectedEntities,pinReceipt,planningContext,plannerRequest,validatePlan,successEvents,matchesCompletionEvent,type Selected} from "./hourly-pursuit.mjs";

type PursuitMemory={startedAt:number;status:HourlyState["status"];goal:string;type:Selected["type"]};
export type HourlyState={recentPursuits?:PursuitMemory[];startedAt:number;expiresAt:number;status:"attempted"|"active"|"completed"|"expired"|"failed";selected?:Selected;baselineId:number;receipts:number[]};
/** Deliberately exclude raw prompts, candidates, and evidence identifiers. */
export function hourlyIntentionView(state:HourlyState|undefined):HourlyIntentionView|null {
 if(!state)return null;
 const selected=state.selected;
 return {startedAt:state.startedAt,expiresAt:state.expiresAt,status:state.status,
   goal:selected?.goal??null,type:selected?.type??null,why:selected?.why??null,
   successCriteria:selected?.successCriteria??[],firstStep:selected?.firstStep??null,
   matchedEvents:state.receipts.length,requiredEvents:selected?.completionProof?.events.length??null};
}
type Event={websiteReceipt?:import("./receipt-identity-store").WebsiteReceiptIdentity;id:number;kind:string;action:string|null;content:string;created_at:string;entities?:EntityRef[];sketchTitleAliases?:string[]};
type Raw=Record<string,unknown>&Pick<OutcomeRecallContext,"menu"|"garden"|"vending">&{
  history:Event[];
  fullness:number;
  priorGoal:string|null;
  food:{trees:NonNullable<OutcomeRecallContext["foodTrees"]>};
  projects:readonly {id:number;title:string;status:"active"|"paused"|"completed"|"abandoned";objective:string;next_step:string|null}[];
};
type ActorPursuit=Omit<Selected,"completionProof"|"type">&{type?:Selected["type"];expiresAt:number;utilityDraftReview?:string};
export type HourlyResult={pursuit?:ActorPursuit;rotated:boolean;completed?:boolean;attempted?:boolean;lostLease?:boolean};
const auditKey=(start:number)=>"hourly-pursuit/"+new Date(start).toISOString().slice(0,10)+"/"+start;
const active=(state:HourlyState):HourlyResult=>{
 if(state.status!=="active"||!state.selected)return {rotated:false};
 const {completionProof,...pursuit}=state.selected;
 const utilityReview=completionProof?.events.find(e=>e.action==="CREATED_TOOL_TEST_REQUESTED")?.contains;
 return {rotated:false,pursuit:{...pursuit,expiresAt:state.expiresAt,...(utilityReview?{utilityDraftReview:utilityReview}: {})}};
};

async function save(env:Env,world:WorldState,lease:string,value:HourlyState,reset=false){
 const expr=reset?"json_remove(json_set(state,'$.hourlyPlanning',json(?),'$.currentGoal',json('null'),'$.boundedGoal',json('null')),'$.intentionProgress','$.actionSequence','$.pendingActionResolution')":"json_set(state,'$.hourlyPlanning',json(?))";
 const result=await env.DB.prepare("UPDATE world SET state="+expr+" WHERE id=1 AND next_tick=?")
   .bind(JSON.stringify(value),lease).run();
 if(result.meta.changes!==1)return false;
 if(reset)delete world.pendingActionResolution;
 world.hourlyPlanning=value;
 return true;
}
async function closure(env:Env,record:HourlyState,now:Date){
 try{await env.ARCHIVES?.put(auditKey(record.startedAt)+"-closure.json",JSON.stringify({
   format:"nimo-hourly-closure-v1",at:now.toISOString(),status:record.status,evidenceIds:record.receipts,
 }));}catch{console.warn("Hourly closure archive unavailable");}
}
async function advanceReceipt(db:D1Database,state:HourlyState,raw:Raw,stableWebsites=false){
 let requirements=state.selected?.completionProof?.events??[];
 const ids=[...state.receipts];
 const ordered=raw.history.filter(e=>(e.kind==="tool"||e.kind==="thought"&&e.action==="WRITE_JOURNAL")&&successEvents.includes(e.action??"")&&
   Number.isSafeInteger(e.id)&&e.id>state.baselineId&&Date.parse(e.created_at)>=Math.floor(state.startedAt/1000)*1000&&Date.parse(e.created_at)<=state.expiresAt)
   .sort((a,b)=>a.id-b.id);
 // Only read new events relevant to the remaining proof, via the existing
 // episodic_memory event_id primary key. No scan or extra writes.
 const actions=new Set(requirements.slice(ids.length).map(r=>r.action));
 let candidates=ordered.filter(e=>e.id>(ids.at(-1)??state.baselineId)&&actions.has(e.action??""));
 if(candidates.length){
   try{
     candidates=await withReceiptEntities(db,candidates,stableWebsites);
   }catch{
     // Do not certify a new creation against a missing identity. Retry on
     // the next tick; a diagnostic read must not stop ordinary actions.
     console.warn("NIMO_HOURLY_RECEIPT_IDENTITY_READ_FAILED");
     return {ids,complete:false,selected:state.selected};
   }
 }
 for(const e of candidates){
   const next=requirements[ids.length];
   if(!next)break;
   if(e.id>(ids.at(-1)??state.baselineId)&&matchesCompletionEvent(next,e,{...raw,websiteStableGoals:stableWebsites})){requirements=pinReceipt(requirements,ids.length,e);ids.push(e.id);}
 }
 const proof=state.selected?.completionProof;
 const enough=(target:number|null,actual:number|null,minimum:boolean)=>target===null||typeof actual==="number"&&Number.isFinite(actual)&&(minimum?actual>=target:actual<=target);
 const complete=!!proof&&ids.length===requirements.length&&enough(proof.minimumFullness,raw.fullness,true)&&
   enough(proof.minimumCoins,raw.garden.coins,true)&&enough(proof.maximumBagUsed,raw.garden.inventoryUsed,false);
 return {ids,complete,selected:state.selected&&proof?{...state.selected,completionProof:{...proof,events:requirements}}:state.selected};
}

export async function liveHourly(env:Env,world:WorldState,lease:string,raw:Raw,now:Date):Promise<HourlyResult>{
 if(env.HOURLY_PURSUIT_ENABLED!=="true"){
   if(world.hourlyPlanning?.status!=="active")return {rotated:false};
   const expired={...world.hourlyPlanning,status:"expired" as const};
   if(!await save(env,world,lease,expired,true))return {rotated:false,lostLease:true};
   await closure(env,expired,now);
   return {rotated:true};
 }
 const ms=now.getTime();
 let prior=world.hourlyPlanning,rotated=false,completed=false;
 const allowDocuments=documentsEnabled(env);
 if(prior?.status==="active"){
   const {ids,complete,selected}=await advanceReceipt(env.DB,prior,raw,websiteStableGoalsEnabled(env));
   const unavailable=(!websiteLifecycleEnabled(env)&&prior.selected?.completionProof?.events.some(e=>/^WEBSITE_(DRAFT_SAVED|REVIEWED|VALIDATED|RELEASE_COMMITTED)$/.test(e.action)))||(env.CREATED_TOOLS_DRY_RUN!=="true"&&prior.selected?.completionProof?.events.some(e=>e.action==="CREATED_TOOL_TEST_REQUESTED"))||!allowDocuments&&(documentText(JSON.stringify(prior.selected))||prior.selected?.completionProof?.events.some(e=>e.action==="WRITE_OK"));
   const status=complete?"completed":ms>=prior.expiresAt||unavailable?"expired":"active";
   if(status!=="active"||ids.length!==prior.receipts.length){
     prior={...prior,receipts:ids,status,selected};
     rotated=status!=="active";completed=status==="completed";
     if(!await save(env,world,lease,prior,rotated))return {rotated:false,lostLease:true};
     if(rotated)await closure(env,prior,now);
   }
 }
 if(prior&&ms<prior.expiresAt)return {...active(prior),rotated,completed};
 if(env.API_BUDGET_ENABLED!=="true"||!env.ARCHIVES)return {rotated,completed};
 const previous=prior?.selected&&(allowDocuments||!documentText(JSON.stringify(prior.selected))&&!prior.selected.completionProof?.events.some(e=>e.action==="WRITE_OK"))?{...prior.selected,startedAt:prior.startedAt,expiresAt:prior.expiresAt,status:prior.status}:null;
 const recentPursuits:PursuitMemory[]=[...(prior?.selected?[{startedAt:prior.startedAt,status:prior.status,goal:prior.selected.goal,type:prior.selected.type}]:[]),...(prior?.recentPursuits??[])].slice(0,3);
 const record:HourlyState={recentPursuits,startedAt:ms,expiresAt:ms+HOUR_MS,status:"attempted",
   baselineId:Math.max(0,...raw.history.map(e=>e.id).filter(Number.isSafeInteger)),receipts:[]};
 // Persist the claim before any paid request; no repeated calls after crash or failure.
 if(!await save(env,world,lease,record))return {rotated:false,lostLease:true};
 const key=auditKey(ms)+".json";
 let request:Record<string,unknown>|undefined,response:unknown;
 try{
   let observedActionHistory:string[]=[];
   const scope=env.ACTION_OUTCOME_RECALL;
   if(scope==="contextual"||scope==="meals"){
     const currentGoal=previous?.status==="completed"||previous?.status==="expired"?null:raw.priorGoal;
     const nextSteps=raw.projects.filter(p=>p.status==="active").slice(0,3).map(p=>p.next_step??p.objective);
     try{
       observedActionHistory=await recallActionOutcomes(env.DB,{
         menu:raw.menu,garden:raw.garden,vending:raw.vending,
         foodTrees:raw.food.trees,fullness:raw.fullness/100,scope,
         goal:[currentGoal,...nextSteps].filter(Boolean).join(" ")||null,
       });
     }catch{console.warn("NIMO_HOURLY_OUTCOME_READ_FAILED");}
   }
   const utilities=await utilityPlannerCard(env.DB,env.CREATED_TOOLS_DRY_RUN==="true",env.CREATED_TOOLS_ENABLED==="true"&&!!env.UTILITY_LOADER)
     .catch(()=>{console.warn("NIMO_UTILITY_CATALOGUE_UNAVAILABLE");return undefined;});
   const recalled=await recallWebsiteArtifacts(env,artifactFocus(raw.priorGoal,previous?.goal,raw.history,raw.projects,true)).catch(()=>[]);
   const websites=await websitePlannerCard(env,now,recalled).catch(()=>{console.warn("NIMO_WEBSITE_CATALOGUE_UNAVAILABLE");return undefined;});
   const context=planningContext({...raw,websites,utilities,previousPursuit:previous,
     recentPursuits:recentPursuits.slice(prior?.selected?1:0,prior?.selected?3:2).filter(p=>allowDocuments||!documentText(p.goal)),observedActionHistory,documentsDisabled:!allowDocuments,
     settings:{rest:env.REST_ACTION_ENABLED!=="false",energy:env.WORK_ENERGY==="true",curiosity:env.CURIOSITY_ENABLED!=="false",
       terminal:env.TERMINAL_ENABLED==="true"&&!!env.WORKSHOP_WRITER,website:env.WEBSITE_PROJECTS_ENABLED==="true"}});
   request=plannerRequest(context,allowDocuments);
   let review:ProjectReview|null=null;
   let stateRefs:string[]=[];
   if(env.PROJECT_COMPLETION_REVIEW_ENABLED==="true"){
     // Reuse this same paid call. Audit the whole request footprint, including
     // the verdict schema/instructions, and trim optional historical context.
     try{
       review=await pendingProjectReview(env.DB);
       if(review&&!allowDocuments){
         if(documentText([review.title,review.objective,review.claim].join(" ")))review=null;
         else review={...review,events:review.events.filter(e=>e.action!=="WRITE_OK"&&!documentText(e.content))};
       }
       const feedback=(await recentProjectReviewFeedback(env.DB)).filter(f=>allowDocuments||!documentText(f.reason));
       if(review||feedback.length){
         stateRefs=projectStateRefs(context);
         const compact={...context,recentEvidence:(context.recentEvidence as unknown[]).slice(0,6),memories:(context.memories as unknown[]).slice(0,6),
           ...(feedback.length?{projectReviewFeedback:feedback}:{}),...(review?{projectReview:{...review,stateRefs}}:{})};
         const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v)).length;
         const ceiling=Math.max(20000,bytes(request));
         let candidate=plannerRequest(compact,allowDocuments);
         if(bytes(candidate)>ceiling){
           compact.memories=compact.memories.slice(0,4);
           compact.recentEvidence=compact.recentEvidence.slice(0,4);
           candidate=plannerRequest(compact,allowDocuments);
         }
         if(bytes(candidate)>ceiling&&Array.isArray(context.knownObjects)){
           Object.assign(compact,{knownObjects:context.knownObjects.map(o=>({...o,note:""}))});
           candidate=plannerRequest(compact,allowDocuments);
         }
         if(bytes(candidate)<=ceiling)request=candidate;
         else {review=null;stateRefs=[];} // keep pending, never buy a second call
       }
     }catch{review=null;stateRefs=[];console.warn("NIMO_PROJECT_REVIEW_READ_FAILED");}
   }
   if(env.HOURLY_PLANNER_MODEL===EMBER_MODEL)request={...request,model:EMBER_MODEL};
   else if(env.HOURLY_PLANNER_MODEL&&env.HOURLY_PLANNER_MODEL!=="gpt-6-luna")throw Error("Unsupported hourly planner model");
   await env.ARCHIVES.put(key,JSON.stringify({format:"nimo-hourly-plan-v1",at:now.toISOString(),status:"attempted",request}));
   const res=await budgetFetch(env,"cognition","https://api.openai.com/v1/responses",{
     method:"POST",headers:{Authorization:"Bearer "+env.OPENAI_API_KEY,"Content-Type":"application/json"},
     body:JSON.stringify(request),signal:AbortSignal.timeout(60000),
   },now,true);
   response=await res.json();
   if(!res.ok)throw Error("provider_http_"+res.status);
   const body=response as {status?:string;output?:{type?:string;content?:{type:string;text?:string}[]}[]};
   if(body.status&&body.status!=="completed")throw Error("incomplete_response");
   const texts=body.output?.filter(o=>o.type==="message").flatMap(o=>o.content??[]).filter(c=>c.type==="output_text").map(c=>c.text??"")??[];
   const parsed=JSON.parse(texts.join(""));
   const selected=bindSelectedEntities(validatePlan(parsed,allowDocuments,utilities?.mode==="draft_only",!!websites,Number(websites?.browser?.remaining)>0,!!raw.menu.worldEditing,!!websites?.stableGoals),raw);
   if(!allowDocuments&&documentText(selected.goal))throw Error("Unavailable pursuit");
   await env.ARCHIVES.put(key,JSON.stringify({format:"nimo-hourly-plan-v1",at:now.toISOString(),status:"selected",request,response,selected}));
   if(!await save(env,world,lease,{...record,status:"active",selected},true))return {rotated:false,lostLease:true};
   if(review){
     const verdict=validateProjectVerdict(parsed.projectVerdict,review,stateRefs);
     if(verdict)try{await commitProjectVerdict(env.DB,review,verdict,lease,now);}catch{console.warn("NIMO_PROJECT_REVIEW_COMMIT_FAILED");}
   }
   return {rotated:true,attempted:true};
 }catch(error){
   const reason=error instanceof BudgetBlocked?"budget_blocked":"planning_failed";
   try{await env.ARCHIVES.put(key,JSON.stringify({format:"nimo-hourly-plan-v1",at:now.toISOString(),status:reason,request,response}));}
   catch{console.warn("Hourly plan archive unavailable");}
   if(!await save(env,world,lease,{...record,status:"failed"}))return {rotated:false,lostLease:true};
   return {rotated,completed,attempted:true};
 }
}
export async function hourlyAuditExport(bucket:R2Bucket,date:string,cursor?:string){
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||new Date(date+"T12:00:00Z").toISOString().slice(0,10)!==date)throw Error("Invalid date");
 const page=await bucket.list({prefix:"hourly-pursuit/"+date+"/",limit:25,...(cursor?{cursor}:{})});
 const records=await Promise.all(page.objects.map(async entry=>{
   const object=await bucket.get(entry.key);
   if(!object)throw Error("Hourly archive missing");
   return JSON.parse(await object.text());
 }));
 return {format:"nimo-hourly-export-v1",date,records,truncated:page.truncated,nextCursor:page.truncated?page.cursor:null};
}
