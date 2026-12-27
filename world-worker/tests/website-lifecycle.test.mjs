import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
import {matchesCompletionEvent,planningContext,plannerRequest,validatePlan} from "../src/decision/hourly-pursuit.mjs";
const {websitePlannerCard,recordWebsiteMilestone}=await importTypeScript(new URL("../src/website-lifecycle.ts",import.meta.url));
const {saveManagedWebsite,executeWebsite}=await importTypeScript(new URL("../src/website-projects.ts",import.meta.url));
const {TERMINAL}=await importTypeScript(new URL("../../shared/world-model/terminal.ts",import.meta.url));
const near={x:TERMINAL.x,y:TERMINAL.y+1},at=new Date("2026-12-24T12:00:00Z"),rev=n=>String(n).padStart(40,"0");
const project={slug:"fixture-monitor",indexHtml:"<h1>PRIVATE SOURCE</h1>",readme:"Garden status",stylesheet:null,script:null};
// Local deterministic Workshop transport. No provider, GitHub or Pages calls.
function fixture(t){
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 const archive=new Map();let generation=0,published=false,revision=null,releaseRevision=null,blockPublication=false;
 const calls=[];
 const env={DB,TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true",
   CREATED_TOOLS_DRY_RUN:"true",CREATED_TOOLS_ENABLED:"false",ARCHIVES:{
     put:async(k,v)=>archive.set(k,v),get:async k=>archive.has(k)?{size:Buffer.byteLength(archive.get(k)),json:async()=>JSON.parse(archive.get(k))}:null},
   WORKSHOP_WRITER:{fetch:async(url,init)=>{
    assert.equal(url,"https://workshop.internal/projects");
    const a=JSON.parse(init.body);calls.push(a.operation);
    if(a.operation==="save_draft"){
     if(revision)return Response.json({status:"failed",reason:"project_exists"},{status:409});
     revision=rev(++generation);return Response.json({status:"saved",slug:a.slug,revision,hasIndex:true});
    }
    if(a.revision!==revision&&a.operation!=="inspect")return Response.json({status:"failed",reason:"stale_revision"},{status:409});
    if(a.operation==="write"){revision=rev(++generation);return Response.json({status:"saved",slug:a.slug,revision,hasIndex:true});}
    if(a.operation==="review")return Response.json({status:"reviewed",slug:a.slug,revision,hasIndex:true,issues:[],check:"static_entrypoint_only"});
    if(a.operation==="validate")return Response.json({status:"validated",slug:a.slug,revision,check:"selected_files_readable_nonempty_entrypoint"});
    if(a.operation==="publish"){
     if(a.files?.includes("app.js")===false&&a.files?.includes("index.html")&&blockPublication)
       return Response.json({status:"release_check_failed",slug:a.slug,revision,issues:["Missing local asset: app.js"],check:"static_entrypoint_only"});
     published=true;releaseRevision=rev(++generation);
     return Response.json({status:"release_committed",slug:a.slug,revision:releaseRevision,draftRevision:revision,deploymentVerified:false});
    }
    if(a.operation==="inspect")return Response.json({status:"ok",slug:a.slug,revision,hasIndex:true,files:[{name:"index.html",bytes:24}]});
    throw Error("Unexpected "+a.operation);
   }}};
 return {env,sqlite,calls,archive,get published(){return published;},set blockPublication(value){blockPublication=value;}};
}
const action=(operation,revision,extra={})=>({name:"manage_website",operation,slug:project.slug,revision,file:null,content:null,offset:null,date:null,files:null,...extra});
const menu=async env=>({tools:["write_code_draft","manage_website"],websiteCard:await websitePlannerCard(env)});
test("private draft persists across hours; review, validation and release require exact revision and do not imply a live site",async t=>{
 const f=fixture(t),{env}=f;
 const initial=await menu(env);
 await assert.rejects(saveManagedWebsite(env,TERMINAL,initial,project,at),/unavailable/);
 const saved=await saveManagedWebsite(env,near,initial,project,at);
 assert.equal(saved.event,"WEBSITE_DRAFT_SAVED");assert.equal(f.published,false);
 let card=await websitePlannerCard(env),draft=card.existing[0];
 assert.equal(draft.stage,"draft_saved");assert.ok(draft.nextActions.includes("review"));assert.ok(draft.nextActions.includes("publish"));
 assert.equal(draft.revision,rev(1));assert.ok(!JSON.stringify(card).includes("PRIVATE SOURCE"));assert.ok(!saved.message.includes(project.slug));
 assert.equal(matchesCompletionEvent({action:saved.event,contains:draft.proof},{kind:"tool",action:saved.event,content:saved.message},{}),true);
 assert.equal(matchesCompletionEvent({action:saved.event,contains:"0".repeat(24)},{kind:"tool",action:saved.event,content:saved.message},{}),false);
 const receipts=[];
 const execute=async (op,revision=draft.revision,extra={})=>executeWebsite(env,near,await menu(env),action(op,revision,extra),new Date(at.getTime()+3600000),r=>receipts.push(r));
 await execute("inspect");
 assert.equal(receipts.length,0);
 await execute("review");assert.equal(receipts.at(-1).event,"WEBSITE_REVIEWED");assert.equal((await websitePlannerCard(env)).existing[0].stage,"reviewed");
 await execute("review");assert.equal(receipts.length,1);
 await execute("validate",draft.revision,{files:["index.html"]});assert.equal((await websitePlannerCard(env)).existing[0].stage,"validated");
 await execute("write",draft.revision,{file:"index.html",content:"new"});
 const next=(await websitePlannerCard(env)).existing[0];assert.equal(next.stage,"draft_saved");assert.notEqual(next.proof,draft.proof);
 await assert.rejects(execute("publish",draft.revision,{files:["index.html"]}),/not confirmed/);
 env.WEBSITE_PUBLISH_ENABLED="false";await assert.rejects(execute("publish",next.revision,{files:["index.html"]}),/not enabled/);
 env.WEBSITE_PUBLISH_ENABLED="true";assert.equal(f.published,false);
 await execute("publish",next.revision,{files:["index.html"]});
 assert.equal(receipts.at(-1).event,"WEBSITE_RELEASE_COMMITTED");
 assert.equal((await websitePlannerCard(env)).existing[0].stage,"release_committed");
 await execute("write",next.revision,{file:"index.html",content:"newer"});
 const later=(await websitePlannerCard(env)).existing[0];assert.equal(later.stage,"draft_saved");assert.equal(later.hasPriorRelease,true);
 assert.ok(!JSON.stringify(receipts).includes(project.slug));
 assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM created_tools").get().n,0);
});
test("invalid responses never create a lifecycle milestone; feature remains opt-in",async t=>{
 const {env,sqlite}=fixture(t);
 await assert.rejects(recordWebsiteMilestone(env,"write",project.slug,{status:"saved",slug:"wrong",revision:rev(1),hasIndex:true},at),/identity/);
 await assert.rejects(recordWebsiteMilestone(env,"review",project.slug,{status:"ok",slug:project.slug,revision:rev(1)},at),/operation/);
 assert.equal(sqlite.prepare("SELECT count(*) AS n FROM website_lifecycle").get().n,0);
 env.WEBSITE_LIFECYCLE_ENABLED="false";assert.equal(await websitePlannerCard(env),undefined);
});
test("hourly request offers distinct lifecycle receipts, never generic website success; proof requires exact current-revision reference",async t=>{
 const {env}=fixture(t);
 await saveManagedWebsite(env,near,await menu(env),project,at);
 const websites=await websitePlannerCard(env);
 const context={at:at.toISOString(),history:[],projects:[],memories:[],websites};
 const control=plannerRequest(planningContext({...context,websites:undefined}));
 const treatment=plannerRequest(planningContext(context));
 assert.doesNotMatch(JSON.stringify(control),/WEBSITE_REVIEWED/);
 assert.doesNotMatch(JSON.stringify(treatment),/WEBSITE_PROJECT_OK/);
 assert.match(JSON.stringify(treatment),/WEBSITE_RELEASE_COMMITTED/);
 const selected={type:"interest",goal:"Review website",why:"Improve it",successCriteria:["Reviewed"],firstStep:"Go to terminal",completionProof:{events:[{action:"WEBSITE_REVIEWED",contains:websites.existing[0].proof}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
 const plan={candidates:[{type:"interest",pursuit:"Review website",evidence:"Saved draft"}],selected};
 assert.equal(validatePlan(plan,true,true,true),selected);
 assert.throws(()=>validatePlan(plan,true,true,false),/Invalid/);
 assert.throws(()=>validatePlan({...plan,selected:{...selected,completionProof:{...selected.completionProof,events:[{action:"WEBSITE_REVIEWED",contains:null}]}}},true,true,true),/Invalid/);
});


test("failed release preflight preserves revision and exposes repair feedback without a receipt",async t=>{
 const f=fixture(t),{env}=f;
 const {websiteInteraction,websiteStepTool}=await importTypeScript(new URL("../src/website-interaction.ts",import.meta.url));
 await saveManagedWebsite(env,near,await menu(env),{...project,script:"console.log('test')"},at);
 f.blockPublication=true;
 const session=await websiteInteraction(env);
 const receipts=[];
 const result=await executeWebsite(env,near,{...await menu(env),websiteInteraction:session},
   websiteStepTool(session,{choice:"publish",files:["index.html"]}),new Date(at.getTime()+1000),r=>receipts.push(r));
 assert.match(result,/Release not committed/);
 assert.deepEqual(receipts,[]);assert.equal(f.published,false);
 const next=await websiteInteraction(env);
 assert.equal(next.revision,session.revision);assert.equal(next.stage,"draft_saved");assert.equal(next.needsRefresh,false);
 assert.deepEqual(next.result.issues,["Missing local asset: app.js"]);
 assert.ok(next.choices.includes("edit"));assert.ok(next.choices.includes("publish"));assert.ok(next.choices.includes("exit"));
 await executeWebsite(env,near,{...await menu(env),websiteInteraction:next},
   websiteStepTool(next,{choice:"publish",files:["index.html","app.js"]}),new Date(at.getTime()+2000),r=>receipts.push(r));
 assert.equal(receipts.length,1);assert.equal(receipts[0].event,"WEBSITE_RELEASE_COMMITTED");
 assert.equal(f.published,true);assert.equal(await websiteInteraction(env),undefined);
});
