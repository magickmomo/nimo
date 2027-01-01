import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript as importTypeScriptForHourly} from "./import-typescript.mjs";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick,default:worker}=await loadWorldWorker();
const answer={candidates:[{type:"interest",pursuit:"Write",evidence:"Workspace exists"}],selected:{
 type:"interest",goal:"Write one garden observation",why:"Document a useful detail",successCriteria:["Document saved"],firstStep:"Write a document",
 completionProof:{events:[{action:"WRITE_OK",contains:null}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null},
}};
const planReply=()=>Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify(answer)}]}],usage:{input_tokens:6000,output_tokens:1200}});
const actorReply=()=>Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{action:"remember",text:"A garden observation.",intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
function fixture(t,flag="true"){
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 const RealDate=Date;
 let ms=RealDate.parse("2026-12-20T12:00:00Z");
 globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[ms]));}static now(){return ms;}};
 t.after(()=>{globalThis.Date=RealDate;});
 sqlite.exec("UPDATE world_control SET autonomous_enabled=1; UPDATE world_settings SET hunger_rate=0; UPDATE world_position SET x=4,y=4; UPDATE world SET next_tick='2026-12-20T11:00:00Z',state=json_set(state,'$.lastTick','2026-12-20T11:00:00Z')");
 const archives=new Map();
 const env={DB,OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna",WORLD_INTERNAL_SECRET:"test",API_BUDGET_ENABLED:"true",
 HOURLY_PURSUIT_ENABLED:flag,ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",INTENTION_PROGRESS:"true",
 EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",REFLECTION_COMMITMENTS:"true",COMPACT_CONTEXT:"true",
 WORLD_PROMPT_CACHE_PILOT:"true",LEAN_WORLD_PROMPT:"true",COMPACT_SPATIAL_CONTEXT:"true",REST_ACTION_ENABLED:"false",CURIOSITY_ENABLED:"false",
 ARCHIVES:{put:async(key,body)=>archives.set(key,body),head:async()=>null,get:async key=>archives.has(key)?{size:Buffer.byteLength(archives.get(key)),text:async()=>archives.get(key),json:async()=>JSON.parse(archives.get(key))}:null,
 list:async({prefix})=>({objects:[...archives.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false})}};
 return {env,sqlite,archives,advance:n=>{ms+=n;},state:()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state)};
}
const isPlan=p=>p.text?.format?.name==="hourly_pursuit";
const context=p=>JSON.parse(p.input.at(-1).content);
test("production tick persists hourly plan, shares budget, retires verified completion and renews",async t=>{
 const f=fixture(t),requests=[];
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const p=JSON.parse(init.body);requests.push(p);
  if(isPlan(p)){assert.equal(p.reasoning.effort,"high");assert.equal(p.max_output_tokens,6000);return planReply();}
  return actorReply();
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(f.state().hourlyPlanning.status,"active");
 assert.equal(requests.length,1);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM api_budget_calls WHERE purpose='cognition'").get().n,1);
 assert.equal([...f.archives.values()].map(JSON.parse).find(a=>a.format==="nimo-hourly-plan-v1").status,"selected");
 f.advance(120000);
 assert.equal((await tick({...f.env})).status,"ok");
 assert.equal(context(requests[1]).hourlyPursuit.goal,answer.selected.goal);
 f.sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool','WRITE_OK','Document saved',?)").run(new Date().toISOString());
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.equal(context(requests[2]).hourlyPursuit,undefined);
 assert.equal(context(requests[2]).currentIntention,null);
 assert.equal(context(requests[2]).completedHourlyPursuit.goal,answer.selected.goal);
 assert.equal(f.state().hourlyPlanning.status,"completed");
 assert.equal(requests.filter(isPlan).length,1);
 f.advance(3600000);assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(context(requests.at(-1)).previousPursuit.status,"completed");
 assert.equal(requests.filter(isPlan).length,2);
 const background=[];
 const snapshot=await worker.fetch(new Request("https://world.test/snapshot",{headers:{Authorization:"Bearer test"}}),f.env,{waitUntil:p=>background.push(p)});
 await Promise.all(background);
 assert.equal(JSON.parse(f.archives.get("snapshots/world-public-v1.json")).snapshot.world.state.hourlyPlanning,undefined);
 assert.equal(snapshot.status,200);
 const publicBody=await snapshot.json();
 assert.equal(publicBody.world.state.hourlyPlanning,undefined);
 assert.equal(publicBody.hourlyIntention,undefined);
 const readSnapshot=async path=>{
   const response=await worker.fetch(new Request("https://world.test"+path,{headers:{Authorization:"Bearer test"}}),f.env,{waitUntil:p=>background.push(p)});
   assert.equal(response.status,200);
   return response.json();
 };
 for(const path of ["/snapshot/owner","/snapshot/live/owner"]){
   const body=await readSnapshot(path);
   assert.equal(body.world.state.hourlyPlanning,undefined);
   assert.deepEqual(body.hourlyIntention,{
     startedAt:f.state().hourlyPlanning.startedAt,expiresAt:f.state().hourlyPlanning.expiresAt,status:"active",
     goal:answer.selected.goal,type:"interest",why:answer.selected.why,successCriteria:answer.selected.successCriteria,
     firstStep:answer.selected.firstStep,matchedEvents:0,requiredEvents:1,
   });
 }
 const livePublic=await readSnapshot("/snapshot/live");
 assert.equal(livePublic.hourlyIntention,undefined);
 assert.equal(livePublic.world.state.hourlyPlanning,undefined);
 assert.equal((await worker.fetch(new Request("https://world.test/snapshot/live/owner"),f.env)).status,401);
 await Promise.all(background);
 assert.equal(JSON.parse(f.archives.get("snapshots/world-public-v1.json")).snapshot.hourlyIntention,undefined);
 const denied=await worker.fetch(new Request("https://world.test/hourly-pursuit/export?date=2026-12-20"),f.env);
 assert.equal(denied.status,401);
 const audit=await worker.fetch(new Request("https://world.test/hourly-pursuit/export?date=2026-12-20",{headers:{Authorization:"Bearer test"}}),f.env);
 assert.equal(audit.status,200);assert.ok((await audit.json()).records.some(x=>x.status==="completed"));
 console.log("Routine request bytes (hourly active/retired)",requests.slice(1,3).map(p=>Buffer.byteLength(JSON.stringify(p))));
});
test("planner failure falls back and is not retried within the hour",async t=>{
 const f=fixture(t),requests=[];
 t.mock.method(globalThis,"fetch",async(_url,init)=>{const p=JSON.parse(init.body);requests.push(p);return isPlan(p)?Response.json({error:"invalid"},{status:500}):actorReply();});
 assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(f.state().hourlyPlanning.status,"failed");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.equal(context(requests[1]).hourlyPursuit,undefined);
 assert.equal(requests.filter(isPlan).length,1);
 f.advance(3600000);assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(context(requests.at(-1)).previousPlanningFailure,"provider_or_budget");
 assert.equal(requests.filter(isPlan).length,2);
});
test("feature off and sleeping do not issue planner requests",async t=>{
 const f=fixture(t,"false"),requests=[];
 t.mock.method(globalThis,"fetch",async(_url,init)=>{requests.push(JSON.parse(init.body));return actorReply();});
 assert.equal((await tick(f.env)).status,"ok");assert.equal(requests.filter(isPlan).length,0);
 assert.equal(f.state().hourlyPlanning,undefined);
 f.sqlite.exec("UPDATE world_control SET autonomous_enabled=0");f.advance(120000);
 assert.equal((await tick({...f.env,HOURLY_PURSUIT_ENABLED:"true"})).status,"sleeping");
 assert.equal(requests.length,1);
});
test("no budget or archive means no planner request",async t=>{
 const f=fixture(t);
 let calls=0;t.mock.method(globalThis,"fetch",async(_url,init)=>{assert.ok(!isPlan(JSON.parse(init.body)));calls++;return actorReply();});
 assert.equal((await tick({...f.env,API_BUDGET_ENABLED:"false"})).status,"ok");
 assert.equal(calls,1);assert.equal(f.state().hourlyPlanning,undefined);
});

test("budget denial is recorded without a provider request or retry storm",async t=>{
 const f=fixture(t),requests=[];
 t.mock.method(globalThis,"fetch",async(_url,init)=>{requests.push(JSON.parse(init.body));return actorReply();});
 f.sqlite.exec("INSERT INTO api_budget_stop(id,reason) VALUES(1,'test stop')");
 assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(f.state().hourlyPlanning.status,"failed");
 assert.equal(requests.length,0);
 assert.ok([...f.archives.values()].map(JSON.parse).some(x=>x.status==="budget_blocked"));
 f.sqlite.exec("DELETE FROM api_budget_stop");f.advance(120000);
 assert.equal((await tick(f.env)).status,"ok");assert.equal(requests.filter(isPlan).length,0);
});

test("live crop sale closes from the committed turnip receipt and counters, not a quote or unrelated sale",async t=>{
 const f=fixture(t),requests=[];
 const selected={...answer.selected,goal:"Sell one stored crop, freeing a bag slot and raising the coin balance.",
  completionProof:{events:[{action:"SELL_ITEM_OK",contains:"crop"}],minimumFullness:null,minimumCoins:9,maximumBagUsed:7}};
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const p=JSON.parse(init.body);requests.push(p);
  return isPlan(p)?Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({...answer,selected})}]}],usage:{input_tokens:9408,output_tokens:2864}}):actorReply();
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 f.sqlite.exec("UPDATE vending_state SET coins=9; DELETE FROM garden_inventory; DELETE FROM world_food_inventory; DELETE FROM wildflower_inventory;");
 const event=(action,content)=>Number(f.sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool',?,?,?)").run(action,content,new Date().toISOString()).lastInsertRowid);
 f.advance(120000);
 event("SELL_QUANTITY_REQUEST","Shop: How many crops to sell?");
 event("SELL_ITEM_OK","SELL_ITEM OK: Sold 1 × amber fruit for 1 coin(s); freed 1 bag slot(s).");
 assert.equal((await tick(f.env)).status,"ok");
 assert.equal(f.state().hourlyPlanning.status,"active");
 f.advance(120000);
 const sale=event("SELL_ITEM_OK","SELL_ITEM OK: Sold 1 × turnip for 3 coin(s); freed 1 bag slot(s).");
 assert.equal((await tick(f.env)).status,"ok");
 assert.equal(f.state().hourlyPlanning.status,"completed");
 assert.deepEqual(f.state().hourlyPlanning.receipts,[sale]);
 assert.ok([...f.archives.values()].map(JSON.parse).some(a=>a.format==="nimo-hourly-closure-v1"&&a.status==="completed"&&a.evidenceIds[0]===sale));
 assert.equal(requests.filter(isPlan).length,1);
});

test("recent milestones persist across hours and measured food evidence reaches the planner",async t=>{
 const f=fixture(t),requests=[];
 f.env.ACTION_OUTCOME_RECALL="contextual";
 const {rememberActionOutcome}=await importTypeScriptForHourly(new URL("../src/memory/index.ts",import.meta.url));
 const {mealActionOutcome}=await importTypeScriptForHourly(new URL("../src/turn/action-outcome.ts",import.meta.url));
 await rememberActionOutcome(f.env.DB,101,mealActionOutcome("amber",40,75,false));
 await rememberActionOutcome(f.env.DB,102,{action:"discard_fruit",target:"red",result:"applied",
   changes:[{metric:"bagSlotsFree",delta:1}]});
 f.sqlite.exec(`UPDATE world_food_trees SET seen_fruit='amber',last_seen_stock=2 WHERE id='tree_004';
   INSERT OR IGNORE INTO world_seen(x,y) VALUES(1,7);
   INSERT INTO world_food_inventory(fruit) SELECT 'red' FROM json_each('[1,2,3,4,5,6,7,8,9]');`);
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   const p=JSON.parse(init.body);requests.push(p);return isPlan(p)?planReply():actorReply();
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.ok(context(requests[0]).observedActionHistory.includes("eat_item(amber): fullness +35 (n=1)"));
 assert.ok(context(requests[0]).observedActionHistory.some(s=>s.includes("discard_fruit(red)")&&s.includes("bagSlotsFree +1")));
 f.sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool','WRITE_OK','Document saved',?)")
   .run(new Date(Date.now()+60000).toISOString());
 f.advance(3600001);
 assert.equal((await tick(f.env)).status,"hourly_planned");
 f.advance(3600001);
 assert.equal((await tick(f.env)).status,"hourly_planned");
 const last=context(requests.at(-1));
 assert.equal(last.previousPursuit.status,"expired");
 assert.equal(last.recentPursuits.length,1);
 assert.equal(last.recentPursuits[0].goal,answer.selected.goal);
 assert.equal(last.recentPursuits[0].status,"completed");
});

test("hourly journal goal completes on a new journal entry; document goals and context are disabled",async t=>{
 const f=fixture(t),requests=[];
 f.env.DOCUMENT_ACTIONS_ENABLED="false";
 f.sqlite.exec(`INSERT INTO documents(path,content,revision) VALUES('old-quiet.txt','Archived sentinel',3);
 INSERT INTO events(kind,action,content) VALUES('tool','WRITE_OK','WRITE OK: old-quiet.txt revision 3'),('thought','WRITE_JOURNAL','I added robots.txt to the Crop Timer website');
 INSERT INTO consolidated_memories_v2(subject,statement,category,status,confidence) VALUES('writing:old','Revise old-quiet.txt','experience','established',0.9);`);
 const selected={...answer.selected,goal:"Add a journal entry about garden light",why:"Capture a new observation",successCriteria:["One journal entry"],firstStep:"Write a new journal entry",completionProof:{events:[{action:"WRITE_JOURNAL",contains:"light"}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   const p=JSON.parse(init.body);requests.push(p);
   assert.doesNotMatch(JSON.stringify(p),/write_document|read_document|old-quiet\.txt|Archived sentinel|WRITE_OK|writing:old/i);
   if(isPlan(p)){
     assert.match(JSON.stringify(p),/I added robots\.txt to the Crop Timer website/);
     return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({candidates:[{type:"interest",pursuit:"Journal",evidence:"Garden light"}],selected})}]}],usage:{input_tokens:6000,output_tokens:1200}});
   }
   if(requests.length===2)return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{action:"write_journal",text:"The garden light is bright.",intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
   return actorReply();
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 // SQLite uses its real clock; align this committed event with the fixture clock.
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='WRITE_JOURNAL'").run(new Date().toISOString());
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.equal(f.state().hourlyPlanning.status,"completed");
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='WRITE_JOURNAL'").get().n,2);
 assert.equal(f.sqlite.prepare("SELECT revision FROM documents WHERE path='old-quiet.txt'").get().revision,3);
});

test("dry-run planner offers a grounded private utility project, carries review state between hours, never invokes loader",async t=>{
 const f=fixture(t),requests=[];
 const {TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
 f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
 f.env.CREATED_TOOLS_DRY_RUN="true";
 // Dry-run must dominate even if the paid flags/binding are accidentally supplied.
 f.env.CREATED_TOOLS_ENABLED="true";let executions=0;
 f.env.UTILITY_LOADER={load(){executions++;throw Error("must not execute")}};
 const event=f.sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool','INSPECT_OK',?,?)");
 event.run("INSPECT OK: plot_001. Dry bed.",new Date(Date.now()-30000).toISOString());
 event.run("INSPECT OK: plot_002. Empty bed.",new Date(Date.now()-10000).toISOString());
 const selected={...answer.selected,goal:"Draft a private plot checker and request review",firstStep:"Save garden-check at Terminal",
  successCriteria:["Private utility draft saved and review requested"],completionProof:{events:[{action:"CREATED_TOOL_TEST_REQUESTED",contains:"garden-check"}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
 let actorCalls=0,plans=0;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   const p=JSON.parse(init.body);requests.push(p);
   if(isPlan(p)){
     const card=context(p).utilities;assert.equal(card.mode,"draft_only");
     assert.equal(context(p).settings.createdTools,undefined);
     if(++plans===1){
       assert.deepEqual(card.existing,[]);
       assert.deepEqual(card.repeatedNeeds,[{need:"plot status",checks:2,distinctTargets:2,decision:"when to water or harvest"}]);
       assert.match(p.input[0].content,/does not execute or pass/);
       return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({...answer,selected})}]}],usage:{input_tokens:5000,output_tokens:200}});
     }
     assert.deepEqual(card.existing,[{id:"garden-check",purpose:"Check beds",revision:1,stage:"awaiting_execution"}]);
     assert.equal(context(p).previousPursuit.status,"completed");
     return planReply();
   }
   if(++actorCalls>2){assert.ok(!context(p).availability.availableHere.some(x=>x.action==="run_tool"||x.action==="manage_tool"&&[x.operation].flat().includes("test")));return actorReply();}
   const c=context(p);
   assert.equal(c.hourlyPursuit.utilityDraftReview,"garden-check");
   assert.match(c.hourlyPursuit.utilityNext,/manage_tool/);
   const save=actorCalls===1;
   if(!save)assert.deepEqual(c.createdTools,[{id:"garden-check",description:"Check beds",revision:1,stage:"draft_saved"}]);
   assert.doesNotMatch(JSON.stringify(p.tools),/"run_tool"|"register"|"unregister"/);
   return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice:{action:"manage_tool",operation:save?"save":"test",toolId:"garden-check",description:save?"Check beds":null,source:save?"export default ()=>{throw Error('private-source-fixture')}":null},goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.equal(f.state().hourlyPlanning.status,"active");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 // SQLite uses host time for its DEFAULT; the Worker fixture uses a frozen clock.
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='CREATED_TOOL_TEST_REQUESTED'").run(new Date().toISOString());
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.equal(f.state().hourlyPlanning.status,"completed");
 assert.equal(executions,0);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM created_tool_daily").get().n,0);
 assert.equal(f.sqlite.prepare("SELECT tested+registered approvals FROM created_tools").get().approvals,0);
 f.advance(3600001);assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(plans,2);
 assert.doesNotMatch(JSON.stringify(requests.filter(isPlan)),/private-source-fixture/);
});

test("website progress survives an hour and leaves terminal; review closes only the exact new committed milestone",async t=>{
 const f=fixture(t),{TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
 const revision="a".repeat(40),slug="monitor-fixture";
 Object.assign(f.env,{TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",
   CREATED_TOOLS_DRY_RUN:"true",CREATED_TOOLS_ENABLED:"false"});
 const near=()=>f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
 near();let calls=0,plans=0,actors=0,proof;
 const payloads=[];
 f.env.WORKSHOP_WRITER={fetch:async(url,init)=>{
   assert.equal(url,"https://workshop.internal/projects");
   const a=JSON.parse(init.body);calls++;
   if(a.operation==="save_draft")return Response.json({status:"saved",slug,revision,hasIndex:true});
   if(a.operation==="inspect")return Response.json({status:"ok",slug,revision,hasIndex:true,files:[{name:"index.html",bytes:40},{name:"README.md",bytes:7}],nextOffset:null});
   assert.equal(a.operation,"review");assert.equal(a.revision,revision);
   return Response.json({status:"reviewed",slug,revision,hasIndex:true,issues:[],check:"static_entrypoint_only"});
 }};
 const choose=(goal,action,contains)=>Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({...answer,selected:{...answer.selected,goal,firstStep:"Visit terminal",successCriteria:["Verified milestone"],completionProof:{events:[{action,contains}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}}})}]}],usage:{input_tokens:5000,output_tokens:150}});
 const act=now=>Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice:now,goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   const p=JSON.parse(init.body),c=context(p);payloads.push(p);
   if(isPlan(p)){
     assert.equal(c.utilities.mode,"draft_only");
     if(++plans===1){assert.deepEqual(c.websites.existing,[]);return choose("Create website draft","WEBSITE_DRAFT_SAVED",null);}
     assert.equal(c.websites.existing[0].id,slug);assert.equal(c.websites.existing[0].stage,"draft_saved");
     assert.equal(c.previousPursuit.status,"completed");assert.ok(!c.localMenu.tools.includes("manage_website"));
     proof=c.websites.existing[0].proof;return choose("Review website","WEBSITE_REVIEWED",proof);
   }
   ++actors;
   if(p.tools?.[0]?.name==="choose_website_step"){
     assert.equal(c.project,slug);assert.equal(c.revision,revision);
     const choice=actors===2?"exit":actors===4?"review":"exit";
     assert.ok(c.choices.some(x=>x.choice===choice));
     return Response.json({output:[{type:"function_call",name:"choose_website_step",arguments:JSON.stringify({choice,file:null,content:null,offset:null,date:null,files:null})}],usage:{input_tokens:200,output_tokens:20}});
   }
   if(actors===1)return act({action:"write_code_draft",slug,indexHtml:"<h1>private-source-website-fixture</h1>",readme:"Monitor",stylesheet:null,script:null});
   if(actors===3){
     assert.equal(c.websites.existing[0].proof,proof);assert.ok(c.websites.existing[0].nextActions.includes("review"));
     return act({action:"manage_website",operation:"inspect",slug,revision:null,file:null,content:null,offset:null,date:null,files:null});
   }
   return actorReply();
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='WEBSITE_DRAFT_SAVED'").run(new Date().toISOString());
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");assert.equal(f.state().hourlyPlanning.status,"completed");
 f.sqlite.exec("UPDATE world_position SET x=4,y=4");
 f.advance(3600001);assert.equal((await tick(f.env)).status,"hourly_planned");
 near();f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='WEBSITE_REVIEWED'").run(new Date().toISOString());
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");assert.equal(f.state().hourlyPlanning.status,"completed");
 assert.equal(calls,3);assert.equal(plans,2);
 assert.doesNotMatch(JSON.stringify(payloads.filter(isPlan)),/private-source-website-fixture/);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE content LIKE '%private-source-website-fixture%'").get().n,0);
 console.log("Website lifecycle fixture input bytes (planner/actor)",payloads.map(p=>Buffer.byteLength(JSON.stringify(p))));
});

test("Terminal wizard owns the next turn, survives failures and critical needs, edits a revision, and releases only after explicit choice",async t=>{
 const f=fixture(t,"false"),{TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
 const slug="modal-fixture",r1="a".repeat(40),r2="b".repeat(40),release="c".repeat(40);
 Object.assign(f.env,{TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",CREATED_TOOLS_DRY_RUN:"true",CREATED_TOOLS_ENABLED:"false"});
 f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
 const session=()=>f.sqlite.prepare("SELECT slug,revision FROM website_interaction").get();
 const operations=[];
 f.env.WORKSHOP_WRITER={fetch:async(url,init)=>{
  assert.equal(url,"https://workshop.internal/projects");
  const a=JSON.parse(init.body);operations.push(a);
  if(a.operation==="save_draft")return Response.json({status:"saved",slug,revision:r1,hasIndex:true});
  if(a.operation==="review")return Response.json({status:"reviewed",slug,revision:r1,hasIndex:true,issues:[],check:"static_entrypoint_only",entrypointPreview:"<h1>private preview sentinel</h1>"});
  if(a.operation==="write"){assert.equal(a.revision,r1);return Response.json({status:"saved",slug,revision:r2,hasIndex:true});}
  if(a.operation==="publish"){assert.equal(a.revision,r2);assert.deepEqual(a.files,["index.html"]);return Response.json({status:"release_committed",slug,revision:release,draftRevision:r2,deploymentVerified:false});}
  if(a.operation==="inspect")return Response.json({status:"ok",slug,revision:r2,hasIndex:true,files:[{name:"index.html",bytes:20},{name:"README.md",bytes:10}],nextOffset:null});
  throw Error("Unexpected workshop call");
 }};
 const draft={action:"write_code_draft",slug,indexHtml:"<h1>draft</h1>",readme:"Monitor",stylesheet:null,script:null};
 const decideReply=now=>Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice:now,goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
 const modalReply=(choice,extra={})=>Response.json({output:[{type:"function_call",name:"choose_website_step",arguments:JSON.stringify({choice,file:null,content:null,offset:null,date:null,files:null,...extra})}],usage:{input_tokens:200,output_tokens:25}});
 let n=0;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const p=JSON.parse(init.body),c=context(p);
  n++;
  if(n===1)return decideReply(draft);
  if(n===3){
   assert.equal(p.tools[0].name,"decide_turn");assert.ok(c.availability.availableHere.some(x=>x.action==="eat"));
   assert.ok(!c.availability.availableHere.some(x=>x.action==="manage_website"||x==="manage_website"));return decideReply({action:"eat",target:"amber"});
  }
  if(n===7){
   assert.equal(p.tools[0].name,"decide_turn");return decideReply(draft);
  }
  assert.equal(p.tools[0].name,"choose_website_step");assert.equal(p.tools.length,1);assert.equal(c.project,slug);
  const choices=p.tools[0].parameters.properties.choice.enum;
  if(n===2){assert.deepEqual(choices,["review","publish","exit"]);return modalReply("travel_to");}
  if(n===4){assert.deepEqual(choices,["review","publish","exit"]);return modalReply("review");}
  if(n===5){
   assert.ok(choices.includes("edit"));assert.ok(!choices.includes("review"));assert.match(c.privateResult.entrypointPreview,/private preview sentinel/);
   return modalReply("edit",{file:"index.html",content:"<h1>revised</h1>"});
  }
  if(n===6){assert.equal(c.revision,r2);assert.deepEqual(choices,["review","publish","exit"]);return modalReply("publish",{files:["index.html"]});}
  if(n===8){assert.equal(c.revision,r2);assert.ok(choices.includes("exit"));return modalReply("exit");}
  throw Error("unexpected provider call "+n);
 });
 const step=async expected=>{f.advance(120000);assert.equal((await tick(f.env)).status,expected);};
 assert.equal((await tick(f.env)).status,"ok");assert.equal(session().revision,r1);
 await step("model_error");assert.equal(session().revision,r1);assert.equal(operations.length,1);
 // Critical hunger supersedes this interaction without silently closing it.
 f.sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.95); INSERT INTO world_food_inventory(fruit) VALUES('amber')");
 await step("ok");assert.equal(session().revision,r1);
 await step("ok");assert.equal(operations.at(-1).operation,"review");
 await step("ok");assert.equal(session().revision,r2);
 await step("ok");assert.equal(session(),undefined);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='WEBSITE_RELEASE_COMMITTED'").get().n,1);
 // Existing slug redirects to inspect, not a second save/commit.
 await step("ok");assert.equal(session().revision,r2);
 assert.equal(operations.filter(x=>x.operation==="save_draft").length,1);assert.equal(operations.at(-1).operation,"inspect");
 await step("ok");assert.equal(session(),undefined);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='WEBSITE_WORKSPACE_EXITED'").get().n,1);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE content LIKE '%private preview sentinel%'").get().n,0);
});

test("reviewed website inherits active publishing pursuit even when actor goal is null; exit and exact release remain voluntary",async t=>{
 const f=fixture(t),{TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
 const slug="observation-notes",revision="a".repeat(40),release="b".repeat(40);
 Object.assign(f.env,{TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",CREATED_TOOLS_DRY_RUN:"true",CREATED_TOOLS_ENABLED:"false"});
 f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
 f.sqlite.prepare("INSERT INTO website_lifecycle(slug,revision,stage,updated_at) VALUES(?,?,'reviewed',?)").run(slug,revision,new Date().toISOString());
 const goal="Publish the reviewed website as a committed release";
 const why="Continue an existing project instead of duplicating it.";
 const successCriteria=["Publish the existing reviewed draft, not a duplicate.","Record the exact release receipt; do not claim live deployment."];
 const firstStep="Reopen the reviewed project and select the release files.";
 let proof,actors=0,plans=0,publishCalls=0;
 const modalPayloads=[];
 f.env.WORKSHOP_WRITER={fetch:async(_url,init)=>{
  const a=JSON.parse(init.body);
  if(a.operation==="inspect")return Response.json({status:"ok",slug,revision,hasIndex:true,files:[{name:"index.html",bytes:40},{name:"styles.css",bytes:20}],nextOffset:null});
  assert.equal(a.operation,"publish");assert.equal(a.slug,slug);assert.equal(a.revision,revision);assert.deepEqual(a.files,["index.html","styles.css"]);publishCalls++;
  return Response.json({status:"release_committed",slug,revision:release,draftRevision:revision,deploymentVerified:false});
 }};
 const inspect=()=>Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice:{action:"manage_website",operation:"inspect",slug,revision:null,file:null,content:null,offset:null,date:null,files:null},goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   const p=JSON.parse(init.body),c=context(p);
   if(isPlan(p)){
     plans++;proof=c.websites.existing[0].proof;
     return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({...answer,selected:{type:"problem",goal,why,successCriteria,firstStep,completionProof:{events:[{action:"WEBSITE_RELEASE_COMMITTED",contains:proof}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}}})}]}],usage:{input_tokens:5000,output_tokens:150}});
   }
   actors++;
   if(actors===1||actors===3){
     assert.equal(c.currentIntention,null);assert.equal(c.hourlyPursuit.goal,goal);
     return inspect();
   }
   if(actors===2||actors===4||actors===6){
     assert.equal(p.tools[0].name,"choose_website_step");assert.equal(p.tools.length,1);
     assert.equal(c.project,slug);assert.equal(c.revision,revision);assert.ok(c.choices.some(x=>x.choice==="exit"));
     if(actors===6){
       assert.equal(c.hourlyPursuit,undefined);assert.equal(c.goal,null);
       return Response.json({output:[{type:"function_call",name:"choose_website_step",arguments:JSON.stringify({choice:"exit",file:null,content:null,offset:null,date:null,files:null})}],usage:{input_tokens:200,output_tokens:25}});
     }
     assert.equal(f.state().currentGoal,null);assert.equal(c.goal,goal);
     assert.deepEqual(c.hourlyPursuit,{goal,why,successCriteria,firstStep,expiresAt:f.state().hourlyPlanning.expiresAt,verifiedMilestones:{matched:0,required:1}});
     assert.ok(c.choices.some(x=>x.choice==="publish"));modalPayloads.push(p);
     return Response.json({output:[{type:"function_call",name:"choose_website_step",arguments:JSON.stringify({choice:actors===2?"exit":"publish",file:null,content:null,offset:null,date:null,files:actors===2?null:["index.html","styles.css"]})}],usage:{input_tokens:200,output_tokens:25}});
   }
   assert.equal(actors,5);assert.equal(c.hourlyPursuit,undefined);assert.equal(c.completedHourlyPursuit.goal,goal);return inspect();
 });
 const step=async()=>{f.advance(120000);assert.equal((await tick(f.env)).status,"ok");};
 assert.equal((await tick(f.env)).status,"hourly_planned");
 await step();await step(); // optional exit does not falsely complete the pursuit
 assert.equal(f.state().hourlyPlanning.status,"active");assert.equal(publishCalls,0);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM website_interaction").get().n,0);
 await step();await step();
 assert.equal(publishCalls,1);
 const receipt=f.sqlite.prepare("SELECT content FROM events WHERE action='WEBSITE_RELEASE_COMMITTED'").get();
 assert.match(receipt.content,new RegExp(proof));
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='WEBSITE_RELEASE_COMMITTED'").run(new Date().toISOString());
 await step();assert.equal(f.state().hourlyPlanning.status,"completed");
 await step(); // reopening after verified completion never resurrects the old hourly pursuit
 assert.equal(plans,1);assert.equal(actors,6);assert.equal(publishCalls,1);
 console.log("Website pursuit modal input bytes",modalPayloads.map(p=>Buffer.byteLength(JSON.stringify(p))));
});

test("released site browser becomes an actual planner/actor workspace; receipts retire hourly use goal",async t=>{
 const f=fixture(t),{TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
 const slug="browser-fixture",revision="a".repeat(40),release="b".repeat(40);
 const controls=[{target:0,tag:"input",type:"text",label:"Note"},{target:1,tag:"button",type:"submit",label:"Save"}];
 Object.assign(f.env,{TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",WEBSITE_BROWSER_ENABLED:"true",CREATED_TOOLS_DRY_RUN:"true",CREATED_TOOLS_ENABLED:"false"});
 f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
 f.sqlite.prepare("INSERT INTO website_lifecycle(slug,revision,stage,release_revision,released_draft_revision,updated_at) VALUES(?,?,?,?,?,?)").run(slug,revision,"release_committed",release,revision,new Date().toISOString());
 f.sqlite.prepare("INSERT INTO website_interaction(id,slug,revision,files_json,updated_at) VALUES(1,?,?,?,?)").run(slug,revision,JSON.stringify(["index.html","app.js"]),new Date().toISOString());
 f.env.WORKSHOP_WRITER={fetch:async()=>{throw Error("Browser does not edit release");}};
 f.env.WEBSITE_BROWSER={fetch:async(_url,init)=>{
  const a=JSON.parse(init.body);assert.equal(a.release,release);const storage={...a.storage};if(a.steps.length)storage.note="PRIVATE NOTE FIXTURE";
  return Response.json({slug,release,observed:true,controls,completed:a.steps.length,text:storage.note??"Garden notebook",errors:[],storage});
 }};
 const payloads=[];let actor=0,plans=0;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const p=JSON.parse(init.body),c=context(p);payloads.push(p);
  if(isPlan(p)){
   plans++;const site=c.websites.existing.find(e=>e.id===slug);assert.ok(site.nextActions.includes("browse"));
   assert.ok(c.websites.browser.remaining>0);assert.equal(site.uses,0);
   const selected={type:"interest",goal:"Use existing garden notes",why:"Record an observation",successCriteria:["Operate its form"],firstStep:"Open website at Terminal",completionProof:{events:[{action:"WEBSITE_INTERACTED",contains:site.releaseProof}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
   return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({candidates:[{type:"interest",pursuit:"Use garden notes",evidence:"Existing release"}],selected})}]}],usage:{input_tokens:5000,output_tokens:100}});
  }
  actor++;assert.equal(p.tools[0].name,"choose_website_step");assert.equal(c.project,slug);
  const choices=p.tools[0].parameters.properties.choice.enum;
  if(actor===1){assert.equal(c.hourlyPursuit.goal,"Use existing garden notes");assert.ok(choices.includes("browse"));assert.ok(!choices.includes("interact"));}
  if(actor===2){assert.ok(choices.includes("interact"));assert.ok(c.privateResult.controls.length);}
  if(actor===3){assert.equal(c.privateResult.text,"PRIVATE NOTE FIXTURE");}
  const choice=actor===1?"browse":actor===2?"interact":"exit",content=actor===2?JSON.stringify([{op:"fill",target:0,value:"Amber note"},{op:"click",target:1}]):null;
  return Response.json({output:[{type:"function_call",name:"choose_website_step",arguments:JSON.stringify({choice,file:null,content,offset:null,date:null,files:null})}],usage:{input_tokens:400,output_tokens:25}});
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 for(let i=0;i<3;i++){f.advance(120000);assert.equal((await tick(f.env)).status,"ok");f.sqlite.prepare("UPDATE events SET created_at=? WHERE action IN ('WEBSITE_OPENED','WEBSITE_INTERACTED')").run(new Date().toISOString());}
 assert.equal(plans,1);assert.equal(actor,3);assert.equal(f.state().hourlyPlanning.status,"completed");
 assert.equal(f.sqlite.prepare("SELECT interactions FROM website_browser_state WHERE slug=?").get(slug).interactions,1);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE content LIKE '%PRIVATE NOTE FIXTURE%'").get().n,0);
 console.log("Browser workspace request sizes (planner, browse, interact, exit bytes)",payloads.map(p=>Buffer.byteLength(JSON.stringify(p))));
});

test("live hourly planning persists the newly created sketch ID and closes only on its finish",async t=>{
 const f=fixture(t);
 f.sqlite.exec("INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture'); INSERT INTO nimo_sketches(title,intention,status,stroke_count,strokes_json) VALUES('Quiet tree','Older drawing','finished',1,'[]')");
 const selected={...answer.selected,goal:"Create and finish a new Quiet tree drawing",completionProof:{events:[{action:"SKETCH_STARTED",contains:"Quiet tree"},{action:"SKETCH_FINISHED",contains:"Quiet tree"}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
 let turns=0;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   if(isPlan(JSON.parse(init.body)))return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({...answer,selected})}]}]});
   if(turns>=3)return actorReply();
   const choice=++turns===1?{action:"sketch",operation:"start",title:"Quiet tree",intention:"New study",paper:null}:turns===2?{action:"sketch",operation:"draw",target:2,strokes:[{points:[[10,10],[30,30]],color:"#aa88cc",width:2,media:"pencil",shape:"line"}]}:{action:"sketch",operation:"finish",target:2,status:"finished"};
   return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice,goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}]});
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 const start=f.sqlite.prepare("SELECT id FROM events WHERE action='SKETCH_STARTED'").get();
 assert.ok(start);const identity=JSON.parse(f.sqlite.prepare("SELECT outcome_json FROM episodic_memory WHERE event_id=?").get(start.id).outcome_json);
 assert.deepEqual(identity.entities,["sketch:2"]);assert.deepEqual(identity.sketchTitleAliases,["Quiet tree"]);
 assert.equal(f.sqlite.prepare("SELECT title FROM nimo_sketches WHERE id=2").get().title,"Quiet tree (2)");
 // SQLite uses its real clock; align committed journal timestamps with the
 // fixture's simulated clock, without changing the actual receipt contents.
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE id=?").run(new Date().toISOString(),start.id);
 f.advance(120000);
 f.sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool','SKETCH_FINISHED','Finished drawing #1',?)").run(new Date().toISOString());
 assert.equal((await tick(f.env)).status,"ok");
 assert.deepEqual(f.state().hourlyPlanning.receipts,[start.id]);
 assert.equal(f.state().hourlyPlanning.selected.completionProof.events[1].contains,"sketch:2");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 const finish=f.sqlite.prepare("SELECT id FROM events WHERE action='SKETCH_FINISHED' AND content='Finished drawing #2'").get();
 assert.ok(finish);
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE id=?").run(new Date().toISOString(),finish.id);
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.equal(f.state().hourlyPlanning.status,"completed");
 assert.deepEqual(f.state().hourlyPlanning.receipts,[start.id,finish.id]);
});

test("Ember High is opt-in for hourly planning, uses AI binding and keeps Luna for the actor",async t=>{
 const f=fixture(t),requests=[];
 f.env.HOURLY_PLANNER_MODEL="meta/muse-ember-1.1";
 f.env.AI={run:async(model,input,options)=>{
   assert.equal(model,"meta/muse-ember-1.1");assert.equal(input.model,undefined);
   assert.equal(input.reasoning.effort,"high");assert.equal(input.max_output_tokens,6000);
   assert.equal(input.text.format.name,"hourly_pursuit");
   assert.deepEqual(options,{gateway:{id:"default",collectLog:false,skipCache:true}});
   return (await planReply()).json();
 }};
 t.mock.method(globalThis,"fetch",async(url,init)=>{requests.push(JSON.parse(init.body));return actorReply();});
 assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(f.state().hourlyPlanning.status,"active");
 assert.equal(requests.length,0);
 assert.equal(f.sqlite.prepare("SELECT model FROM api_budget_calls WHERE purpose='cognition'").get().model,"meta/muse-ember-1.1");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.equal(requests.length,1);assert.equal(requests[0].model,"gpt-6-luna");
});


// Same reduced production harvest/eat regression (24930/24931, trace 31455)
// in fresh, isolated Worker copies. All responses are fixed; this measures the
// request contract and replay outcome, not the model's counterfactual choices.
test("matched offline pursuit trials capture complete routine and fuller requests",async t=>{
 const reports=[];
 const selected={...answer.selected,goal:"Harvest and sell a carrot",firstStep:"Harvest the carrot",
  successCriteria:["Harvest a carrot and sell it"],completionProof:{events:[
   {action:"HARVEST_CROP_OK",contains:"plot:plot_001"},{action:"SELL_ITEM_OK",contains:"item:carrot"}],
   minimumFullness:null,minimumCoins:5,maximumBagUsed:null}};
 for(const fuller of [false,true]){
  const pair=[];
  for(const arm of ["reference","exact","adaptive"]){
   await t.test((fuller?"fuller":"routine")+" / "+arm,async t=>{
    const f=fixture(t),requests=[];
    Object.assign(f.env,{BOUNDED_GOALS:"true",DOCUMENT_ACTIONS_ENABLED:"false",REFLECTION_FOLLOW_THROUGH:"true",
     HOURLY_PLANNER_MODEL:"meta/muse-ember-1.1",WORLD_EDITING_ENABLED:"true",ACTION_OUTCOME_RECALL:"contextual",DRAWING_FEEDBACK:"spatial",
     CONDITIONAL_ART_HISTORY:"true",AGGREGATE_GOAL_PROGRESS:"true",CREATED_TOOLS_DRY_RUN:"true",CREATED_TOOLS_ENABLED:"false",
     EXACT_ACTION_SCHEMA:arm==="reference"?"false":"true",ADAPTIVE_PURSUIT_CONTEXT:arm==="adaptive"?"true":"false"});
    if(fuller){
     const {TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
     f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
     Object.assign(f.env,{TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",WEBSITE_BROWSER_ENABLED:"true"});
     f.env.WORKSHOP_WRITER={fetch:async()=>{throw Error("Unexpected Workshop action in offline replay");}};
     f.env.WEBSITE_BROWSER={fetch:async()=>{throw Error("Unexpected browser action in offline replay");}};
     for(let i=0;i<3;i++)f.sqlite.prepare("INSERT INTO nimo_projects(title,objective,next_step,status) VALUES(?,?,?,'active')").run("Study "+i,"Observe a different garden feature. ".repeat(6),"Compare the latest observation with a previous visit.");
     for(let i=0;i<12;i++)f.sqlite.prepare("INSERT INTO consolidated_memories_v2(subject,statement,category,status,confidence) VALUES(?,?,'experience','established',0.9)").run("garden:lesson_"+i,"Observed changes in the garden across several visits. ".repeat(3));
    }
    f.sqlite.exec("DELETE FROM garden_inventory; DELETE FROM world_food_inventory; DELETE FROM wildflower_inventory; UPDATE vending_state SET coins=0;");
    f.env.AI={run:async(model,p)=>{
     assert.equal(model,"meta/muse-ember-1.1");
     assert.ok(isPlan(p));requests.push({model,...p});
     return {status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({...answer,selected})}]}],usage:{input_tokens:5000,output_tokens:200}};
    }};
    t.mock.method(globalThis,"fetch",async(_url,init)=>{
     const p=JSON.parse(init.body);requests.push(p);
     assert.ok(!isPlan(p),"planner must use the mocked Ember binding");
     return actorReply();
    });
    assert.equal((await tick(f.env)).status,"hourly_planned");
    assert.equal(f.state().hourlyPlanning.status,"active");
    f.advance(120000);
    const ev=f.sqlite.prepare("INSERT INTO events(id,kind,action,content,created_at) VALUES(?,'tool',?,?,?)");
    ev.run(24930,"HARVEST_CROP_OK","HARVEST_CROP OK: Harvested one carrot from plot_001",new Date().toISOString());
    ev.run(24931,"EAT_OK","Ate carrot.",new Date().toISOString());
    // The snapshot already has the committed harvest receipt from a prior tick.
    f.sqlite.exec("UPDATE world SET state=json_set(state,'$.hourlyPlanning.receipts',json('[24930]'))");
    assert.equal((await tick(f.env)).status,"ok");
    assert.equal(requests.length,2,"no extra cognition call");
    const [planner,actor]=requests;
    const c=context(actor);
    assert.equal(c.hourlyPursuit.goal,selected.goal);
    assert.equal(f.state().hourlyPlanning.status,"active");
    assert.deepEqual(f.state().hourlyPlanning.receipts,[24930]);
    if(arm==="adaptive"){
     assert.equal(c.hourlyPursuit.nextMilestone.condition,"Sale target is not in the current bag.");
     assert.equal(c.hourlyPursuit.verifiedMilestones.matched,1);
     assert.notEqual(c.hourlyPursuit.firstStep,selected.firstStep);
    }else assert.equal(c.hourlyPursuit.firstStep,selected.firstStep);
    const bytes=p=>Buffer.byteLength(JSON.stringify(p));
    const approx=p=>Math.ceil(bytes(p)/3);
    pair.push({arm,plannerBytes:bytes(planner),actorBytes:bytes(actor),plannerEstimatedTokens:approx(planner),actorEstimatedTokens:approx(actor),
     model:actor.model,actorOutputLimit:actor.max_output_tokens,plannerModel:planner.model,plannerOutputLimit:planner.max_output_tokens});
   });
  }
  assert.equal(pair.length,3);
  for(const row of pair.slice(1)){
   for(const key of ["model","actorOutputLimit","plannerModel","plannerOutputLimit"])assert.equal(row[key],pair[0][key]);
   assert.equal(row.plannerBytes,pair[0].plannerBytes,"actor flags must not change the hourly plan request");
  }
  reports.push({scenario:fuller?"fuller-terminal":"routine",arms:pair});
 }
 // Heuristic only, not provider token usage; include the whole wire payload.
 console.log("NIMO_MATCHED_OFFLINE_REQUEST_SIZES "+JSON.stringify({estimate:"ceil(UTF-8 JSON bytes / 3); not provider token count",reports}));
});

test("29 Dec regression: planner publish then open accepts stable slug and binds actual new release",async t=>{
 const f=fixture(t),{TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
 const slug="pollinator-snapshot-reflection",target="website:"+slug,revision="a".repeat(40),release="b".repeat(40);
 Object.assign(f.env,{TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",WEBSITE_BROWSER_ENABLED:"true",WEBSITE_ARTIFACT_MEMORY_ENABLED:"true",WEBSITE_STABLE_GOALS_ENABLED:"true",EXACT_ACTION_SCHEMA:"true",ADAPTIVE_PURSUIT_CONTEXT:"true"});
 f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
 f.sqlite.prepare("INSERT INTO website_lifecycle(slug,revision,stage,updated_at) VALUES(?,?,'reviewed',?)").run(slug,revision,new Date().toISOString());
 // Start inside existing workspace; no duplicate draft creation or live deployment.
 f.sqlite.prepare("INSERT INTO website_interaction(id,slug,revision,files_json,updated_at) VALUES(1,?,?,?,?)").run(slug,revision,JSON.stringify(["index.html"]),new Date().toISOString());
 let publishes=0,opens=0,plans=0,actors=0;
 f.env.WORKSHOP_WRITER={fetch:async(_url,init)=>{
  const a=JSON.parse(init.body);assert.equal(a.slug,slug);
  if(a.operation==="inspect")return Response.json({status:"ok",slug,revision,hasIndex:true,files:[{name:"index.html",bytes:40}],nextOffset:null});
  assert.equal(a.operation,"publish");publishes++;
  return Response.json({status:"release_committed",slug,revision:release,draftRevision:revision,deploymentVerified:false});
 }};
 f.env.WEBSITE_BROWSER={fetch:async(_url,init)=>{
  const a=JSON.parse(init.body);assert.equal(a.release,release);opens++;
  return Response.json({slug,release,observed:true,controls:[],completed:0,text:"Garden notes",errors:[],storage:{}});
 }};
 const goal="Publish the reviewed pollinator-snapshot-reflection site at Terminal and verify that it opens in the private release browser.";
 const modal=(choice,files=null)=>Response.json({output:[{type:"function_call",name:"choose_website_step",arguments:JSON.stringify({choice,file:null,content:null,offset:null,date:null,files})}],usage:{input_tokens:500,output_tokens:30}});
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const p=JSON.parse(init.body),c=context(p);
  if(isPlan(p)){
   plans++;assert.equal(c.websites.existing[0].stage,"reviewed");assert.equal(c.websites.existing[0].releaseProof,undefined);
   const selected={...answer.selected,goal,why:"Complete existing work without a duplicate.",firstStep:"Inspect the reviewed site at Terminal.",successCriteria:["Release committed","Release opens"],completionProof:{events:[{action:"WEBSITE_RELEASE_COMMITTED",contains:target},{action:"WEBSITE_OPENED",contains:target}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
   return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({...answer,selected})}]}],usage:{input_tokens:5000,output_tokens:150}});
  }
  actors++;
  if(actors===1){assert.equal(c.hourlyPursuit.goal,goal);return modal("publish",["index.html"]);}
  if(actors===2){
   assert.equal(c.hourlyPursuit.verifiedMilestones.matched,1);assert.equal(f.state().hourlyPlanning.selected.completionProof.events[1].websiteRevision,release);
   return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice:{action:"manage_website",operation:"inspect",slug,revision:null,file:null,content:null,offset:null,date:null,files:null},goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
  }
  if(actors===3){assert.equal(c.hourlyPursuit.verifiedMilestones.matched,1);return modal("browse");}
  assert.equal(c.hourlyPursuit,undefined);return modal("exit");
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(f.state().hourlyPlanning.status,"active");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");assert.equal(publishes,1);
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='WEBSITE_RELEASE_COMMITTED'").run(new Date().toISOString());
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");assert.equal(opens,0);
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");assert.equal(opens,1);
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='WEBSITE_OPENED'").run(new Date().toISOString());
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");assert.equal(f.state().hourlyPlanning.status,"completed");
 assert.equal(plans,1);assert.equal(publishes,1);assert.equal(opens,1);assert.equal(f.state().hourlyPlanning.receipts.length,2);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='WEBSITE_DRAFT_SAVED'").get().n,0);
});

test("live utility lifecycle uses actual committed revision, exact offers and verified progress",async t=>{
 const f=fixture(t),requests=[];
 const {TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
 f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
 Object.assign(f.env,{CREATED_TOOLS_ENABLED:"true",CREATED_TOOLS_DRY_RUN:"false",EXACT_ACTION_SCHEMA:"true"});
 let executions=0;
 // Known fixed synthetic code only; remote Worker isolation is separately tested in deployment.
 f.env.UTILITY_LOADER={load(options){
  executions++;assert.equal(options.globalOutbound,null);assert.deepEqual(options.limits,{cpuMs:10,subRequests:0});
  return {getEntrypoint:()=>({fetch:async request=>{
   const snapshot=await request.json();assert.equal(snapshot.version,1);
   return Response.json({visible:snapshot.garden.length});
  }})};
 }};
 const selected={...answer.selected,goal:"Create and reuse a private garden utility",firstStep:"Save garden-check at Terminal",
  successCriteria:["Save, test, register and run the same revision"],completionProof:{events:["garden-check","test:garden-check","register:garden-check","run:garden-check"].map(contains=>({action:"CREATED_TOOL_OK",contains})),minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
 let actors=0;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   const p=JSON.parse(init.body);requests.push(p);
   if(isPlan(p)){assert.equal(context(p).utilities.mode,"execution");return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({...answer,selected})}]}],usage:{input_tokens:5000,output_tokens:200}});}
   const c=context(p),n=actors++;
   if(n>=4)return actorReply();
   const operations=c.availability.availableHere.filter(x=>x?.action==="manage_tool").flatMap(x=>x.operation);
   assert.ok(operations.includes("save"));assert.equal(operations.includes("register"),n===2);
   assert.equal(c.availability.availableHere.some(x=>x?.action==="run_tool"),n===3);
   const operation=["save","test","register"][n];
   const choice=n===3?{action:"run_tool",toolId:"garden-check"}:{action:"manage_tool",operation,toolId:"garden-check",description:n===0?"Count visible beds":null,source:n===0?"export default world => ({visible:world.garden().length})":null};
   return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice,goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 for(let n=0;n<4;n++){
   f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
   f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='CREATED_TOOL_OK'").run(new Date().toISOString());
 }
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.equal(f.state().hourlyPlanning.status,"completed");
 assert.equal(executions,2);
 assert.deepEqual({...f.sqlite.prepare("SELECT revision,tested,registered FROM created_tools").get()},{revision:1,tested:1,registered:1});
 assert.equal(f.sqlite.prepare("SELECT runs FROM created_tool_daily").get().runs,2);
 const outcomes=f.sqlite.prepare("SELECT content FROM events WHERE action='CREATED_TOOL_OK' ORDER BY id").all().map(r=>r.content);
 assert.equal(outcomes.length,4);
 assert.match(outcomes[1],/^Test result garden-check \(revision 1\)/);
 assert.equal(outcomes[2],"Registered garden-check (revision 1).");
 assert.match(outcomes[3],/^Utility result garden-check \(revision 1\)/);
 console.log("Live utility actor request bytes",requests.filter(p=>!isPlan(p)).map(p=>Buffer.byteLength(JSON.stringify(p))));
});

test("utility failure reaches the next actor with revision and API shape, not raw exception text",async t=>{
 const f=fixture(t),requests=[];
 const {TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
 f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
 Object.assign(f.env,{CREATED_TOOLS_ENABLED:"true",CREATED_TOOLS_DRY_RUN:"false",EXACT_ACTION_SCHEMA:"true",ADAPTIVE_PURSUIT_CONTEXT:"true"});
 // Reduced regression: the authored draft assumed garden() was an object.
 const bad="export default world=>world.garden().plots.map(p=>p.stage)";
 f.sqlite.prepare("INSERT INTO created_tools(id,description,source,revision,tested,registered) VALUES(?,?,?,?,0,0)").run("garden-check","Check visible crops",bad,1);
 const asModule=source=>"data:text/javascript;base64,"+Buffer.from(source).toString("base64");
 let executions=0;
 f.env.UTILITY_LOADER={load(options){
   executions++;assert.equal(options.globalOutbound,null);assert.deepEqual(options.limits,{cpuMs:10,subRequests:0});
   const wrapper=options.modules["index.js"].replace('"./utility.js"',JSON.stringify(asModule(options.modules["utility.js"])));
   return {getEntrypoint:()=>({fetch:async request=>(await import(asModule(wrapper))).default.fetch(request)})};
 }};
 const selected={...answer.selected,goal:"Test a private garden utility",firstStep:"Test garden-check at Terminal",
  successCriteria:["Test the current revision successfully"],completionProof:{events:[{action:"CREATED_TOOL_OK",contains:"test:garden-check"}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}};
 let actors=0;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   const p=JSON.parse(init.body);requests.push(p);
   if(isPlan(p)){
     assert.match(context(p).utilities.api,/garden\(\):\[/);
     return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({...answer,selected})}]}],usage:{input_tokens:5000,output_tokens:200}});
   }
   const c=context(p);
   if(actors++===0)return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice:{action:"manage_tool",operation:"test",toolId:"garden-check",description:null,source:null},goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
   return actorReply();
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='CREATED_TOOL_FAILED'").run(new Date().toISOString());
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 const c=context(requests.at(-1));
   assert.match(c.utilityResult,/Utility test garden-check \(revision 1\): Cannot read map on undefined or null/);
   assert.match(c.utilityApi,/garden\(\):\[/);
   assert.equal(c.createdTools[0].tested,false);
   assert.equal(c.createdTools[0].registered,false);
   assert.equal(c.availability.availableHere.some(x=>x?.action==="run_tool"),false);
   assert.equal(c.availability.availableHere.filter(x=>x?.action==="manage_tool").flatMap(x=>x.operation).includes("register"),false);
   assert.equal(c.hourlyPursuit.verifiedMilestones.matched,0);
 assert.equal(executions,1);
 assert.equal(f.sqlite.prepare("SELECT runs FROM created_tool_daily").get().runs,1);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='CREATED_TOOL_OK'").get().n,0);
 assert.match(f.sqlite.prepare("SELECT content FROM events WHERE action='CREATED_TOOL_FAILED'").get().content,/Cannot read map on undefined or null/);
 assert.deepEqual({...f.sqlite.prepare("SELECT revision,tested,registered,source FROM created_tools").get()},{revision:1,tested:0,registered:0,source:bad});
 console.log("Utility failure actor request bytes",requests.filter(p=>!isPlan(p)).map(p=>Buffer.byteLength(JSON.stringify(p))));
});

// Reduced reconstruction of Jan 1's reported 20/20 allowance failure. The
// original private archived request/snapshot was not supplied to this fixture.
const utilityPlan=(events)=>({...answer,selected:{...answer.selected,goal:"Prepare and test garden-snapshot",firstStep:"Work on garden-snapshot at Terminal",successCriteria:["Test current revision"],completionProof:{events:events.map(contains=>({action:"CREATED_TOOL_OK",contains})),minimumFullness:null,minimumCoins:null,maximumBagUsed:null}}});
const utilityReply=(operation,id="garden-snapshot")=>Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice:{action:"manage_tool",operation,toolId:id,description:operation==="save"?"Garden status":null,source:operation==="save"?"export default world=>world.garden()":null},goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
async function allowanceFixture(t,runs){
 const f=fixture(t);
 const start=new Date("2027-01-01T12:00:00Z");
 f.advance(start.getTime()-Date.now());
 const {TERMINAL}=await importTypeScriptForHourly(new URL("../../shared/world-model/terminal.ts",import.meta.url));
 f.sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
 f.sqlite.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastTick',?)").run("2027-01-01T11:00:00Z","2027-01-01T11:00:00Z");
 f.sqlite.prepare("INSERT INTO created_tools(id,description,source,revision,tested,registered) VALUES(?,?,?,?,0,0)").run("garden-snapshot","Garden status","export default world=>world.garden()",4);
 f.sqlite.prepare("INSERT INTO created_tool_daily(day,runs) VALUES(?,?)").run("2027-01-01",runs);
 Object.assign(f.env,{CREATED_TOOLS_ENABLED:"true",CREATED_TOOLS_DRY_RUN:"false",EXACT_ACTION_SCHEMA:"true",ADAPTIVE_PURSUIT_CONTEXT:"true"});
 let executions=0;
 f.env.UTILITY_LOADER={load(){executions++;return {getEntrypoint:()=>({fetch:async()=>Response.json({ok:true})})};}};
 return {...f,executions:()=>executions};
}
const planResponse=plan=>Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify(plan)}]}],usage:{input_tokens:5000,output_tokens:200}});
const operations=c=>c.availability.availableHere.filter(x=>x?.action==="manage_tool").flatMap(x=>x.operation);
const markReceipts=f=>f.sqlite.prepare("UPDATE events SET created_at=? WHERE action='CREATED_TOOL_OK'").run(new Date().toISOString());

test("20/20: saving stays possible, source receipt is separate, exact next milestone deferred, reset optional",async t=>{
 const f=await allowanceFixture(t,20),requests=[];
 let actors=0,plans=0;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const p=JSON.parse(init.body);requests.push(p);
  if(isPlan(p)){
   if(plans++===0){assert.equal(context(p).utilities.remaining,0);return planResponse(utilityPlan(["garden-snapshot","test:garden-snapshot"]));}
   const c=context(p);
   assert.equal(c.utilities.remaining,20);
   assert.equal(c.deferredUtilities[0].revision,5);assert.equal(c.deferredUtilities[0].availability.status,"available");
   return planResponse({...answer,selected:{...answer.selected,completionProof:null,goal:"Explore the garden"}});
  }
  const c=context(p);
  if(actors++===0){
   assert.ok(operations(c).includes("save"));assert.ok(!operations(c).includes("test"));
   assert.ok(!c.availability.availableHere.some(x=>x?.action==="run_tool"));
   return utilityReply("save");
  }
  return actorReply();
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 f.advance(120000);const saved=await tick(f.env);assert.equal(saved.status,"ok");assert.match(saved.toolOutcome,/Testing is unavailable until 2027-01-02T00:00:00/);
 assert.equal(f.sqlite.prepare("SELECT content FROM events WHERE action='CREATED_TOOL_OK'").get().content,"Saved utility draft garden-snapshot (revision 5).");
 markReceipts(f);f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 let c=context(requests.at(-1)),state=f.state().hourlyPlanning;
 assert.equal(state.status,"deferred");assert.equal(state.receipts.length,1);assert.equal(state.selected.completionProof.events[1].revision,5);
 assert.equal(c.hourlyPursuit,undefined);assert.equal(c.utilityExecution.status,"temporarily_unavailable");assert.match(c.utilityGuidance,/draft is preserved/);
 assert.equal(c.deferredUtilities[0].revision,5);assert.equal(c.deferredUtilities[0].availability.status,"temporarily_unavailable");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");assert.equal(f.state().hourlyPlanning.status,"deferred");assert.equal(plans,1);
 assert.equal(f.executions(),0);assert.equal(f.sqlite.prepare("SELECT runs FROM created_tool_daily").get().runs,20);
 f.advance(Date.parse("2027-01-02T08:00:00Z")-Date.now());assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(f.state().hourlyPlanning.selected.goal,"Explore the garden");assert.equal(f.state().hourlyPlanning.status,"active");assert.equal(plans,2);
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");c=context(requests.at(-1));
 assert.ok(operations(c).includes("test"));assert.ok(!operations(c).includes("register"));assert.equal(c.hourlyPursuit.goal,"Explore the garden");
 assert.equal(f.executions(),0);
 console.log("Allowance regression request bytes",requests.map(p=>Buffer.byteLength(JSON.stringify(p))));
});

test("20/20: newly selected blocked test is deferred before any actor call; editing invalidates it",async t=>{
 const f=await allowanceFixture(t,20),requests=[];let actors=0;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const p=JSON.parse(init.body);requests.push(p);
  if(isPlan(p))return planResponse(utilityPlan(["test:garden-snapshot"]));
  return actors++===0?utilityReply("save"):actorReply();
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 assert.equal(f.state().hourlyPlanning.status,"deferred");assert.equal(f.state().hourlyPlanning.deferredUtilities[0].revision,4);
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.equal(context(requests.at(-1)).hourlyPursuit,undefined);
 markReceipts(f);f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 assert.deepEqual(f.state().hourlyPlanning.deferredUtilities,[]);assert.equal(f.state().hourlyPlanning.receipts.length,0);
 assert.equal(f.sqlite.prepare("SELECT revision,tested FROM created_tools").get().revision,5);
 assert.equal(f.executions(),0);
});

test("19/20: one real test consumes the allowance; the next exact test defers before a queued execution",async t=>{
 const f=await allowanceFixture(t,19),requests=[];
 f.sqlite.prepare("INSERT INTO created_tools(id,description,source,revision,tested,registered) VALUES(?,?,?,?,0,0)").run("second-check","Another draft","export default ()=>1",2);
 let actors=0;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
  const p=JSON.parse(init.body);requests.push(p);
  if(isPlan(p))return planResponse(utilityPlan(["test:garden-snapshot","test:second-check"]));
  return actors++===0?utilityReply("test"):actorReply();
 });
 assert.equal((await tick(f.env)).status,"hourly_planned");
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");markReceipts(f);
 assert.equal(f.executions(),1);
 // Even a stale persisted attempted utility tail cannot bypass current eligibility.
 const state=f.state();state.actionSequence={remaining:[{name:"manage_tool",operation:"test",toolId:"second-check",description:null,source:null}],length:2,expiresAt:Date.now()+300000,criticalAtStart:false};
 f.sqlite.prepare("UPDATE world SET state=?").run(JSON.stringify(state));
 f.advance(120000);assert.equal((await tick(f.env)).status,"ok");
 const c=context(requests.at(-1)),hourly=f.state().hourlyPlanning;
 assert.equal(hourly.status,"deferred");assert.equal(hourly.receipts.length,1);assert.equal(hourly.deferredUtilities[0].id,"second-check");assert.equal(hourly.deferredUtilities[0].revision,2);
 assert.equal(c.hourlyPursuit,undefined);assert.ok(!operations(c).includes("test"));
 assert.equal(f.state().actionSequence,undefined);assert.equal(f.executions(),1);
 assert.equal(f.sqlite.prepare("SELECT runs FROM created_tool_daily").get().runs,20);
 assert.equal(requests.filter(isPlan).length,1);
});

test("live and replay ticks consume identical utility cards and defer the same blocked exact revision",async t=>{
 let liveCard,replayCard,liveDeferred,replayDeferred;
 await t.test("live",async t=>{
  const f=await allowanceFixture(t,20);
  const db=f.env.DB,reads={rows:0,quota:0};
  f.env.DB={...db,prepare(sql){if(sql.startsWith("SELECT id,description,registered,tested,revision FROM created_tools"))reads.rows++;if(sql.startsWith("SELECT runs FROM created_tool_daily"))reads.quota++;return db.prepare(sql);}};
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
   const p=JSON.parse(init.body);
   if(isPlan(p)){liveCard=context(p).utilities;return planResponse(utilityPlan(["test:garden-snapshot"]));}
   assert.equal(context(p).hourlyPursuit,undefined);liveDeferred=context(p).deferredUtilities;return actorReply();
  });
  assert.equal((await tick(f.env)).status,"hourly_planned");assert.deepEqual(reads,{rows:1,quota:1});
  assert.equal(f.state().hourlyPlanning.status,"deferred");assert.equal(f.state().hourlyPlanning.deferredUtilities[0].revision,4);
  f.advance(120000);assert.equal((await tick(f.env)).status,"ok");assert.equal(f.executions(),0);assert.deepEqual(reads,{rows:2,quota:2});
 });
 await t.test("replay",async t=>{
  const f=await allowanceFixture(t,20);
  const {hourlyController}=await importTypeScriptForHourly(new URL("../src/decision/hourly-pursuit.mjs",import.meta.url));
  const closures=[];
  const controller=hourlyController({choose:async p=>{replayCard=context(p).utilities;return utilityPlan(["test:garden-snapshot"]);},onClose:c=>closures.push(c)});
  t.mock.method(globalThis,"fetch",async(_url,init)=>{const c=context(JSON.parse(init.body));assert.equal(c.hourlyPursuit,undefined);replayDeferred=c.deferredUtilities;return actorReply();});
  assert.equal((await tick(f.env,true,controller)).status,"ok");
  assert.equal(closures[0].status,"deferred");assert.deepEqual(closures[0].evidenceIds,[]);
  f.advance(120000);assert.equal((await tick(f.env,true,controller)).status,"ok");assert.equal(closures.length,1);assert.equal(f.executions(),0);
 });
 assert.deepEqual(replayCard,liveCard);assert.deepEqual(replayDeferred,liveDeferred);assert.equal(liveDeferred[0].revision,4);
 assert.equal(liveCard.executionAvailability.status,"temporarily_unavailable");
 assert.deepEqual(liveCard.existing[0].available,["save"]);
});
