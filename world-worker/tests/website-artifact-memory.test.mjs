import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
import {matchesCompletionEvent,validatePlan,plannerRequest} from "../src/decision/hourly-pursuit.mjs";
const imp=p=>importTypeScript(new URL(p,import.meta.url));
const {websitePlannerCard,recordWebsiteMilestone}=await imp("../src/website-lifecycle.ts");
const {artifactFocus,authoredProfile,recallWebsiteArtifacts,artifactRecallQuery}=await imp("../src/memory/website-artifacts.ts");
const {withReceiptEntities}=await imp("../src/decision/receipt-identity-store.ts");
const {liveHourly}=await imp("../src/decision/live-hourly.ts");
const {TERMINAL}=await imp("../../shared/world-model/terminal.ts");
const {tick}=await loadWorldWorker();
const migration=readFileSync(new URL("../migrations/107_website_artifact_memory.sql",import.meta.url),"utf8");
const config=Object.fromEntries([...readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8").matchAll(/^([A-Z_]+) = "([^"]*)"$/gm)].map(m=>m.slice(1)));
const rev=n=>String(n).padStart(40,"0");
const target="pollinator-observation-log";
const slugs=[target,"ethical-pollinator-routine","garden-observation-notes","pollinator-field-log","pollinator-field-notes","pollinator-observation-checklist","pollinator-observation-routine","pollinator-release-notes","pollinator-snapshot-checklist","pollinator-snapshot-field-guide","pollinator-snapshot-journal","pollinator-snapshot-log","pollinator-snapshot-note"];
const at=new Date();
const flags={TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true"};
function fixture(t,seed=false){
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 const env={...config,...flags,WEBSITE_ARTIFACT_MEMORY_ENABLED:"false",WEBSITE_STABLE_GOALS_ENABLED:"false",DB,WORKSHOP_WRITER:{},ARCHIVES:{put:async()=>{},get:async()=>null},OPENAI_API_KEY:"offline",API_BUDGET_ENABLED:"false",WEBSITE_BROWSER_ENABLED:"false"};
 if(seed){
  for(const [i,slug] of slugs.entries())sqlite.prepare("INSERT INTO website_lifecycle VALUES(?,?,'release_committed',?,?,?)").run(slug,rev(i+1),rev(i+50),rev(i+1),new Date(at.getTime()-100000+i*1000).toISOString());
  sqlite.exec(migration);sqlite.exec(migration);
 }
 return {env,sqlite};
}
test("legacy artefacts backfill without inventing purpose or writing duplicate profiles; relevant older sites displace recent drafts",async t=>{
 const {env,sqlite}=fixture(t,true);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM website_artifact_profiles").get().n,13);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM website_artifact_profiles WHERE purpose IS NOT NULL OR related_project_id IS NOT NULL").get().n,0);
 sqlite.exec("UPDATE website_lifecycle SET stage='draft_saved' WHERE slug LIKE 'pollinator-snapshot-%'");
 const focus=artifactFocus("Add a weather field to my pollinator observation log",null,[],[]);
 assert.ok(!(await websitePlannerCard(env)).existing.some(x=>x.id===target));
 assert.deepEqual(await recallWebsiteArtifacts(env,focus),[]);
 env.WEBSITE_ARTIFACT_MEMORY_ENABLED="true";
 const hits=await recallWebsiteArtifacts(env,focus);
 assert.equal(hits[0].id,target);assert.equal(hits[0].hasPriorRelease,true);
 const card=await websitePlannerCard(env,at,hits);
 assert.equal(card.existing[0].id,target);assert.equal(card.existing.length,5);
 assert.ok(!JSON.stringify(card).includes("creation_intention"));
 assert.ok((await recallWebsiteArtifacts(env,artifactFocus("Keep track of pollinators",null,[],[]))).length>0);
 assert.deepEqual(await recallWebsiteArtifacts(env,artifactFocus("Eat amber",null,[],[])),[]);
 const project={id:1,title:"Pollinator observation",objective:"Investigate pollinators",next_step:"Record observations",status:"active"};
 assert.ok((await recallWebsiteArtifacts(env,artifactFocus(null,null,[],[project],true))).length>0);
 assert.deepEqual(await recallWebsiteArtifacts(env,artifactFocus(null,null,[{kind:"visitor",action:null,content:target}],[],false)),[]);
 const query=artifactRecallQuery(focus);
 const explain=sqlite.prepare("EXPLAIN QUERY PLAN "+query.sql).all(...query.bindings).map(x=>x.detail).join("\n");
 assert.match(explain,/SEARCH website_artifact_terms USING PRIMARY KEY/);
 assert.doesNotMatch(explain,/SCAN website_artifact_terms|SCAN l\b/);
 assert.match(explain,/SEARCH website_lifecycle USING/);
});
test("purpose and conservative project relation are written only for verified saves; edits retain identity and original association",async t=>{
 const {env,sqlite}=fixture(t);env.WEBSITE_ARTIFACT_MEMORY_ENABLED="true";
 const project={id:7,title:"Weather notebook",objective:"Observe weather",next_step:"Track cloudy days",status:"active"};
 const slug="field-log";
 const profile=authoredProfile("Record temperatures and rainfall each day","Work on my Weather notebook",[project]);
 assert.equal(profile.relatedProjectId,7);
 assert.equal(authoredProfile("Record weather","Weather notebook",[{...project,id:1},{...project,id:2}]).relatedProjectId,undefined);
 await assert.rejects(recordWebsiteMilestone(env,"save_draft",slug,{status:"failed",slug,revision:rev(1)},at,profile));
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM website_artifact_profiles").get().n,0);
 await recordWebsiteMilestone(env,"save_draft",slug,{status:"saved",slug,revision:rev(1),hasIndex:true},at,profile);
 assert.equal((await recallWebsiteArtifacts(env,artifactFocus("Track rainfall",null,[],[])))[0].id,slug);
 await recordWebsiteMilestone(env,"write",slug,{status:"saved",slug,revision:rev(2),hasIndex:true},at,authoredProfile("Record clouds and sun",null,[]));
 const row=sqlite.prepare("SELECT * FROM website_artifact_profiles WHERE slug=?").get(slug);
 assert.equal(row.purpose,"Record clouds and sun");assert.equal(row.related_project_id,7);assert.equal(row.creation_intention,"Work on my Weather notebook");
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM website_artifact_profiles").get().n,1);
 assert.equal((await recallWebsiteArtifacts(env,artifactFocus("Observe clouds",null,[],[])))[0].id,slug);
 assert.deepEqual(await recallWebsiteArtifacts(env,artifactFocus("Rainfall",null,[],[])),[]);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE content LIKE '%Record clouds%' OR content LIKE '%field-log%'").get().n,0);
});
test("stable lifecycle receipts complete the correct updated website across revisions, not another site or a preexisting draft",async t=>{
 const {env,sqlite}=fixture(t,true);
 env.WEBSITE_STABLE_GOALS_ENABLED="true";
 const card=await websitePlannerCard(env,at,[ ]);
 assert.equal(card.stableGoals,true);
 const original=(await websitePlannerCard(env,at,[ ])).existing[0];
 const baseline=sqlite.prepare("SELECT COALESCE(MAX(id),0) n FROM events").get().n;
 const initialProof=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(target+"@"+rev(1)));
 const oldHash=Buffer.from(initialProof).subarray(0,12).toString("hex");
 const edit=await recordWebsiteMilestone(env,"write",target,{status:"saved",slug:target,revision:rev(100),hasIndex:true},at);
 const other=await recordWebsiteMilestone(env,"write",slugs[1],{status:"saved",slug:slugs[1],revision:rev(101),hasIndex:true},at);
 const publish=await recordWebsiteMilestone(env,"publish",target,{status:"release_committed",slug:target,draftRevision:rev(100),revision:rev(102),deploymentVerified:false},at);
 const newSlug="new-weather-log";
 const first=await recordWebsiteMilestone(env,"save_draft",newSlug,{status:"saved",slug:newSlug,revision:rev(200),hasIndex:true},at);
 const all=sqlite.prepare("SELECT * FROM events WHERE id>? ORDER BY id DESC").all(baseline);
 const attached=await withReceiptEntities(env.DB,all,true); const ev=id=>attached.find(e=>e.id===id);
 const goal={action:"WEBSITE_RELEASE_COMMITTED",contains:"website:"+target};
 assert.equal(matchesCompletionEvent(goal,ev(publish.id),{}),true);
 assert.equal(matchesCompletionEvent({...goal,contains:"website:"+slugs[1]},ev(publish.id),{}),false);
 assert.equal(matchesCompletionEvent(goal,{...ev(publish.id),websiteReceipt:undefined},{}),false);
 assert.equal(matchesCompletionEvent({...goal,contains:oldHash},ev(publish.id),{}),false);
 assert.equal(matchesCompletionEvent({action:"WEBSITE_DRAFT_SAVED",contains:null},ev(edit.id),{websiteStableGoals:true}),false);
 assert.equal(matchesCompletionEvent({action:"WEBSITE_DRAFT_SAVED",contains:null},ev(first.id),{websiteStableGoals:true}),true);
 assert.equal(matchesCompletionEvent({action:"WEBSITE_DRAFT_SAVED",contains:"website:"+target},ev(other.id),{}),false);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE content LIKE '%"+target+"%'").get().n,0);
 assert.equal((await withReceiptEntities(env.DB,all,false)).some(e=>e.websiteReceipt),false);
 const selected={type:"interest",goal:"Update the observation log",why:"Record weather",firstStep:"Open log",successCriteria:["Release the revised log"],completionProof:{events:[{action:"WEBSITE_DRAFT_SAVED",contains:"website:"+target},goal],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
 const plan={candidates:[{type:"interest",pursuit:selected.goal,evidence:"Existing site"}],selected};
 assert.throws(()=>validatePlan(plan,true,false,true),/completion proof/);
 assert.equal(validatePlan(plan,true,false,true,false,false,true).goal,selected.goal);
 const invalid={...plan,selected:{...selected,completionProof:{...selected.completionProof,events:[{action:"WEBSITE_RELEASE_COMMITTED",contains:"website:bad/slug"}]}}};
 assert.throws(()=>validatePlan(invalid,true,false,true,false,false,true),/completion proof/);
 const now=new Date(at.getTime()+5000),lease=now.toISOString();
 sqlite.prepare("UPDATE world SET next_tick=?").run(lease);
 const world={hourlyPlanning:{startedAt:at.getTime()-10000,expiresAt:at.getTime()+3600000,status:"active",selected,baselineId:baseline,receipts:[]}};
 await liveHourly({...env,HOURLY_PURSUIT_ENABLED:"true"},world,lease,{history:all,projects:[],garden:{},menu:{},fullness:80},now);
 assert.equal(world.hourlyPlanning.status,"completed");assert.deepEqual(world.hourlyPlanning.receipts,[edit.id,publish.id]);
 assert.equal(original.stage,"release_committed");
});
test("matched ordinary actor contexts recall relevant sites away from Terminal with flag on only; tools unchanged",async t=>{
 const reqs=[];
 for(const enabled of [false,true]){
  const {env,sqlite}=fixture(t,true);
  env.WEBSITE_ARTIFACT_MEMORY_ENABLED=String(enabled);env.HOURLY_PURSUIT_ENABLED="false";
  sqlite.exec("UPDATE world_position SET x=1,y=1; UPDATE world_settings SET hunger_rate=0; UPDATE world SET state=json_set(state,'$.currentGoal','Add a weather field to my pollinator observation log','$.emotions.hunger',0.15),next_tick='2020-01-01T00:00:00Z'");
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async(_url,init)=>{reqs.push(JSON.parse(init.body));return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{action:"remember",text:"Observation",intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null})}]})};
  try{assert.equal((await tick(env,true)).status,"ok");}finally{globalThis.fetch=oldFetch;}
 }
 const user=r=>JSON.parse(r.input.at(-1).content);
 assert.equal(user(reqs[0]).recalledWebsites,undefined);
 assert.equal(user(reqs[1]).recalledWebsites[0].id,target);
 assert.equal(user(reqs[1]).websites,undefined);
 assert.deepEqual(reqs[0].tools,reqs[1].tools);
 assert.equal(user(reqs[1]).availability.availableHere.includes("manage_website"),false);
 if(process.env.NIMO_TOKENIZER){
  const {getEncoding}=await import(pathToFileURL(process.env.NIMO_TOKENIZER));const enc=getEncoding("o200k_base");
  const counts=reqs.map(p=>enc.encode(JSON.stringify(p)).length);
  console.log("Artifact recall actor text-token estimate (baseline, recall):",counts);
  assert.ok(Math.max(...counts)<=6000);
 }
});

test("matched fuller contexts preserve the existing tool menu, recall before the hourly choice and at Terminal, and fit the text ceiling",async t=>{
 // Exercise the scheduled path at a fixed awake time regardless of when CI runs.
 const RealDate=Date,awake=new RealDate(at);awake.setUTCHours(12,0,0,0);
 globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[awake.getTime()]));}static now(){return awake.getTime();}};
 t.after(()=>{globalThis.Date=RealDate;});
 const pairs={actor:[],terminal:[],planner:[]};
 for(const mode of Object.keys(pairs))for(const enabled of [false,true]){
  const {env,sqlite}=fixture(t,true);
  env.WEBSITE_ARTIFACT_MEMORY_ENABLED=String(enabled);env.HOURLY_PURSUIT_ENABLED=mode==="planner"?"true":"false";
  env.API_BUDGET_ENABLED=mode==="planner"?"true":"false";
  if(mode==="planner"){env.HOURLY_PLANNER_MODEL="gpt-6-luna";env.WEBSITE_BROWSER_ENABLED="true";env.WEBSITE_BROWSER={};}
  sqlite.exec(`UPDATE world_control SET autonomous_enabled=1; UPDATE world_settings SET hunger_rate=0; UPDATE world SET state=json_set(state,'$.currentGoal','Improve my pollinator observation log','$.emotions.hunger',0.2,'$.lastTick','2020-01-01T00:00:00Z'),next_tick='2020-01-01T00:00:00Z';
    UPDATE vending_state SET inspected_at=CURRENT_TIMESTAMP,coins=20;
    INSERT INTO nimo_projects(title,objective,next_step) VALUES ('Pollinator study','Investigate whether pollinators visit garden flowers','Record observations in the pollinator observation log'),('Garden map','Draw paths across the garden','Compare surrounding terrain');
    INSERT INTO garden_inventory(kind) VALUES ('watering_can'),('carrot_seeds'),('carrot'),('trowel');
    INSERT INTO world_food_inventory(fruit) VALUES('amber');
    UPDATE world_food_trees SET last_seen_stock=1,seen_fruit=fruit,last_inspected_at=CURRENT_TIMESTAMP;
    UPDATE garden_plots SET planted_at=0,watered_at=0;
    INSERT INTO consolidated_memories_v2(subject,statement,category,status,confidence) VALUES
    ('place:well','The well is the place to refill my watering can before watering the plots. I can check whether the surrounding paths remain accessible.','place','established',0.9),
    ('place:flower','The flowers are living things that regrow over time. The patch has a persistent location and identity.','place','established',0.9),
    ('project:pollinator','My pollinator studies use observations of the flowers and paths; compare weather during each observation.','experience','established',0.9);
    UPDATE website_artifact_profiles SET purpose='Record pollinator sightings, weather and observation duration using a checklist.' WHERE slug='${target}';`);
  for(let i=0;i<7;i++)sqlite.prepare("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES(?,?,0,3,0)").run("wildflowers_fixture_"+i,i);
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(...(mode==="terminal"?[TERMINAL.x,TERMINAL.y-1]:[10,4]));
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async(_url,init)=>{
    const p=JSON.parse(init.body);pairs[mode].push(p);
    if(mode==="planner")return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({candidates:[{type:"interest",pursuit:"Study garden",evidence:"Garden"}],selected:{type:"interest",goal:"Inspect flowers",why:"Learn about them",successCriteria:["Inspect"],firstStep:"Travel",completionProof:null}})}]}],usage:{input_tokens:5000,output_tokens:100}});
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{action:"remember",text:"Observation",intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null})}]});
  };
  try{assert.equal((await tick(env,mode!=="planner")).status,mode==="planner"?"hourly_planned":"ok");}finally{globalThis.fetch=oldFetch;}
 }
 const context=p=>JSON.parse(p.input.at(-1).content);
 assert.equal(context(pairs.actor[0]).recalledWebsites,undefined);
 assert.equal(context(pairs.actor[1]).recalledWebsites[0].id,target);
 for(const mode of ["terminal","planner"]){
  assert.ok(!context(pairs[mode][0]).websites.existing.some(x=>x.id===target));
  assert.equal(context(pairs[mode][1]).websites.existing[0].id,target);
 }
 assert.deepEqual(pairs.actor[0].tools,pairs.actor[1].tools);
 assert.deepEqual(pairs.terminal[0].tools,pairs.terminal[1].tools);
 if(process.env.NIMO_TOKENIZER){
  const {getEncoding}=await import(pathToFileURL(process.env.NIMO_TOKENIZER));const enc=getEncoding("o200k_base");
  for(const [mode,requests] of Object.entries(pairs)){
   const counts=requests.map(p=>enc.encode(JSON.stringify(p)).length);
   console.log("Fuller "+mode+" text-token estimate (baseline, recall):",counts);
   assert.ok(Math.max(...counts)<=6000,mode+" exceeds 6k: "+counts);
  }
 }
});

test("verified Terminal saves and README reads persist purpose; a deleted entrypoint is not a new first draft",async t=>{
 const {env,sqlite}=fixture(t,true);
 env.WEBSITE_ARTIFACT_MEMORY_ENABLED="true";env.WEBSITE_STABLE_GOALS_ENABLED="true";
 const {saveManagedWebsite,executeWebsite}=await imp("../src/website-projects.ts");
 const near={x:TERMINAL.x,y:TERMINAL.y+1};
 const fresh="temperature-notebook";
 let readContent="Record soil moisture and morning temperature.",revision=rev(700);
 env.WORKSHOP_WRITER={fetch:async(_url,init)=>{
  const {operation,slug,file,content}=JSON.parse(init.body);
  if(operation==="save_draft")return Response.json({status:"saved",slug,revision,hasIndex:true});
  if(operation==="read")return Response.json({status:"ok",revision:slug===target?rev(1):revision,file,content:readContent});
  if(operation==="write"){
   if(content==="rejected")return Response.json({status:"failed"},{status:409});
   revision=rev(701);return Response.json({status:"saved",slug,revision,hasIndex:true});
  }
  throw Error("Unexpected operation "+operation);
 }};
 const menu=async()=>({tools:["write_code_draft","manage_website"],websiteCard:await websitePlannerCard(env,at)});
 const act=async(operation,slug,rev,file,content=null)=>executeWebsite(env,near,await menu(),{name:"manage_website",operation,slug,revision:rev,file,content,offset:null,date:null,files:null},at);
 const saved=await saveManagedWebsite(env,near,await menu(),{slug:fresh,indexHtml:"<h1>Notebook</h1>",readme:"Record wind direction.",stylesheet:null,script:null},at,authoredProfile(null,"Keep a weather record",[]));
 assert.equal((await recallWebsiteArtifacts(env,artifactFocus("Wind direction",null,[],[])))[0].id,fresh);
 await act("read",target,rev(1),"README.md");
 assert.equal(sqlite.prepare("SELECT purpose FROM website_artifact_profiles WHERE slug=?").get(target).purpose,readContent);
 await assert.rejects(act("write",fresh,revision,"README.md","rejected"),/not confirmed/);
 assert.equal(sqlite.prepare("SELECT purpose FROM website_artifact_profiles WHERE slug=?").get(fresh).purpose,"Record wind direction.");
 await act("write",fresh,revision,"README.md","Record the daily sunshine.");
 assert.equal(sqlite.prepare("SELECT purpose FROM website_artifact_profiles WHERE slug=?").get(fresh).purpose,"Record the daily sunshine.");
 assert.equal(sqlite.prepare("SELECT first_draft FROM website_receipt_identity WHERE event_id=?").get(saved.id).first_draft,1);
 await recordWebsiteMilestone(env,"delete",fresh,{status:"saved",slug:fresh,revision:rev(702),hasIndex:false},at);
 const restored=await recordWebsiteMilestone(env,"write",fresh,{status:"saved",slug:fresh,revision:rev(703),hasIndex:true},at);
 assert.equal(sqlite.prepare("SELECT first_draft FROM website_receipt_identity WHERE event_id=?").get(restored.id).first_draft,0);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM events WHERE content LIKE '%wind direction%' OR content LIKE '%sunshine%' OR content LIKE '%soil moisture%'").get().n,0);
});
