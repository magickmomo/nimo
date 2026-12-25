import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
import {plannerRequest,planningContext,validatePlan,matchesCompletionEvent} from "../src/decision/hourly-pursuit.mjs";
const {websitePlannerCard}=await importTypeScript(new URL("../src/website-lifecycle.ts",import.meta.url));
const {openWebsiteInteraction,websiteInteraction,websiteStepTool,assertWebsiteStep}=await importTypeScript(new URL("../src/website-interaction.ts",import.meta.url));
const {executeWebsite}=await importTypeScript(new URL("../src/website-projects.ts",import.meta.url));
const {TERMINAL}=await importTypeScript(new URL("../../shared/world-model/terminal.ts",import.meta.url));
const near={x:TERMINAL.x,y:TERMINAL.y+1},now=new Date(),slug="garden-notes",revision="a".repeat(40),release="b".repeat(40);
const controls=[{target:0,tag:"input",type:"text",label:"Note"},{target:1,tag:"button",type:"submit",label:"Save"}];
async function fixture(t){
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());const archives=new Map(),requests=[];
 const env={DB,TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true",CREATED_TOOLS_DRY_RUN:"true",
 ARCHIVES:{put:async(k,v)=>archives.set(k,v),get:async k=>archives.has(k)?{size:Buffer.byteLength(archives.get(k)),json:async()=>JSON.parse(archives.get(k))}:null},
 WORKSHOP_WRITER:{fetch:async()=>{throw Error("Browser must never edit or publish")}},
 WEBSITE_BROWSER_ENABLED:"true",WEBSITE_BROWSER:{fetch:async(url,init)=>{
  assert.equal(url,"https://website-browser.internal/use");const a=JSON.parse(init.body);requests.push(a);assert.equal(a.slug,slug);assert.equal(a.release,release);
  const storage={...a.storage};if(a.steps.length)storage.notes=a.steps[0].value;
  return Response.json({slug,release,observed:true,controls,errors:[],completed:a.steps.length,text:storage.notes??"Garden notes",storage});
 }}};
 await DB.prepare("INSERT INTO website_lifecycle(slug,revision,stage,release_revision,released_draft_revision,updated_at) VALUES(?,?,?,?,?,?)").bind(slug,revision,"release_committed",release,revision,now.toISOString()).run();
 await openWebsiteInteraction(env,slug,revision,["index.html","app.js"],now);
 const receipts=[];
 const step=async(choice,content=null,at=now)=>{
  const workspace=await websiteInteraction(env);const action=websiteStepTool(workspace,{choice,content});
  assertWebsiteStep(workspace,action,true);
  return executeWebsite(env,near,{tools:["manage_website"],websiteInteraction:workspace,websiteCard:await websitePlannerCard(env)},action,at,r=>receipts.push(r));
 };
 return {env,sqlite,step,requests,receipts,archives};
}
test("released website is offered only when enabled, actions use prior observed targets, and private storage persists",async t=>{
 const f=await fixture(t),{env,step,requests,receipts,sqlite}=f;
 env.WEBSITE_BROWSER_ENABLED="false";assert.ok(!(await websiteInteraction(env)).choices.includes("browse"));assert.equal((await websitePlannerCard(env)).browser,undefined);
 env.WEBSITE_BROWSER_ENABLED="true";let session=await websiteInteraction(env);assert.ok(session.choices.includes("browse"));assert.ok(!session.choices.includes("interact"));
 await step("browse");assert.equal(receipts[0].event,"WEBSITE_OPENED");
 session=await websiteInteraction(env);assert.ok(session.choices.includes("interact"));assert.equal(session.result.controls[0].label,"Note");
 await assert.rejects(step("interact",JSON.stringify([{op:"click",target:99}])),/displayed control/);
 const content=JSON.stringify([{op:"fill",target:0,value:"Amber note"},{op:"click",target:1}]);
 await step("interact",content,new Date(now.getTime()+1000));assert.equal(receipts[1].event,"WEBSITE_INTERACTED");
 await step("browse",null,new Date(now.getTime()+2000));assert.equal(requests[2].storage.notes,"Amber note");
 assert.equal((await websiteInteraction(env)).result.text,"Amber note");
 const card=await websitePlannerCard(env);assert.equal(card.browser.remaining,3);assert.equal(card.existing[0].uses,1);assert.equal(card.existing[0].opens,2);
 assert.doesNotMatch(JSON.stringify(card),/Amber note/);
 assert.ok(receipts.every(r=>!r.message.includes(slug)&&!r.message.includes("Amber note")));
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM created_tools").get().n,0);
 // The current release proof is required, not the draft proof or a guessed receipt.
 const req={action:"WEBSITE_INTERACTED",contains:card.existing[0].releaseProof};
 const event={kind:"tool",action:receipts[1].event,content:receipts[1].message};
 assert.equal(matchesCompletionEvent(req,event,{}),true);
 assert.equal(matchesCompletionEvent({...req,contains:card.existing[0].proof},event,{}),false);
 const ctx=planningContext({at:now.toISOString(),history:[],projects:[],memories:[],websites:card});
 assert.match(JSON.stringify(plannerRequest(ctx)),/WEBSITE_INTERACTED/);
 const selected={type:"interest",goal:"Use garden notes",why:"Record observation",successCriteria:["Record a note"],firstStep:"Open website at Terminal",completionProof:{events:[req],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
 const plan={candidates:[{type:"interest",pursuit:"Use garden notes",evidence:"Published notes site"}],selected};
 assert.equal(validatePlan(plan,true,true,true,true),selected);assert.throws(()=>validatePlan(plan,true,true,true,false));
 // Six reservations, including failed requests, are the daily maximum.
 for(let i=0;i<3;i++)await step("browse",null,new Date(now.getTime()+3000+i*1000));
 assert.equal(requests.length,6);assert.equal((await websitePlannerCard(env)).browser.remaining,0);assert.ok(!(await websiteInteraction(env)).choices.includes("browse"));
});
test("stale release targets and unconfirmed browser replies fail closed; no verified use",async t=>{
 const f=await fixture(t),{env,step,requests,receipts,sqlite}=f;
 await step("browse");const old=await websiteInteraction(env);
 await env.DB.prepare("UPDATE website_lifecycle SET release_revision=? WHERE slug=?").bind("c".repeat(40),slug).run();
 assert.ok(!(await websiteInteraction(env)).choices.includes("interact"));
 const action=websiteStepTool(old,{choice:"interact",content:JSON.stringify([{op:"click",target:1}])});
 await assert.rejects(executeWebsite(env,near,{tools:["manage_website"],websiteInteraction:old,websiteCard:await websitePlannerCard(env)},action,now),/displayed control/);
 assert.equal(requests.length,1);
 env.WEBSITE_BROWSER.fetch=async()=>Response.json({observed:true,slug:"wrong",release:"c".repeat(40)});
 await step("browse",null,new Date(now.getTime()+1000));
 assert.equal(receipts.length,1);assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='WEBSITE_INTERACTED'").get().n,0);
 assert.equal((await websiteInteraction(env)).result.status,"browser_unconfirmed");
});
