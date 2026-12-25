import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {DatabaseSync} from "node:sqlite";
const [repo,arm,scenario,snapshot,at,out,mode="offline"]=process.argv.slice(2);
const paid=mode==="paid";
const cap=160000; // micro-GBP, 16p per arm; 6 arms maximum 96p.
if(!["control","treatment"].includes(arm)||!["unfinished","interrupted","multiple"].includes(scenario)||!["paid","offline"].includes(mode))throw Error("Bad parameters");
if(paid&&(!process.env.OPENAI_API_KEY||snapshot==="synthetic"))throw Error("Paid replay requires fresh private snapshot and provider credential");
const root=resolve(repo,"world-worker");
const load=f=>import(pathToFileURL(resolve(root,f)));
const {sqliteAdapter,isolatedWorld,loadWorldWorker}=await load("scripts/isolated-world.mjs");
const {importSnapshot}=await load("scripts/snapshot-experiment.mjs");
const {tick}=await loadWorldWorker();
const config=readFileSync(resolve(root,"wrangler.toml"),"utf8").split(/^\[vars\]\s*$/m)[1].split(/^\[/m)[0];
const vars=Object.fromEntries([...config.matchAll(/^([A-Z_0-9]+)\s*=\s*("[^"]*")\s*$/gm)].map(m=>[m[1],JSON.parse(m[2])]));
const raw=snapshot==="synthetic"?null:readFileSync(snapshot,"utf8");
const db=raw?importSnapshot(raw):isolatedWorld().sqlite;
const start=Date.parse(at); if(!Number.isFinite(start))throw Error("Bad clock");
const RealDate=Date;let ms=start;
globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[ms]));}static now(){return ms;}};
const native=new DatabaseSync(":memory:");
for(const name of ["strftime","datetime","date","time","unixepoch","julianday"]){
 const offset=name==="strftime"?1:0,statements=new Map();
 db.function(name,{varargs:true},(...args)=>{
  if(args.length===offset||args[offset]==="now")args[offset]=new Date().toISOString();
  if(!statements.has(args.length))statements.set(args.length,native.prepare("SELECT "+name+"("+Array(args.length).fill("?").join(",")+") AS v"));
  return statements.get(args.length).get(...args).v;
 });
}
db.function("current_timestamp",()=>new Date().toISOString().slice(0,19).replace("T"," "));
const now=()=>new Date().toISOString(),offset=()=>Math.round((ms-start)/1000);
const hash=s=>createHash("sha256").update(s).digest("hex");
const digest=raw?hash(raw):"synthetic";
db.exec("DELETE FROM api_budget_calls; DELETE FROM api_budget_totals; DELETE FROM api_budget_stop; UPDATE world_control SET autonomous_enabled=1; UPDATE world_journey SET status='idle',path='[]',step_index=0,started_at=NULL,paused_at=NULL; UPDATE world_position SET x=7,y=10; UPDATE nimo_sketches SET status='abandoned' WHERE status='drawing';");
const s=JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
for(const k of ["hourlyPlanning","currentGoal","boundedGoal","intentionProgress","actionSequence","pendingActionResolution","budgetPause","restPause","lastRestedAt","pendingIntent"])delete s[k];
s.lastTick=new Date(start-60000).toISOString();s.emotions.hunger=scenario==="interrupted"?0.88:0.25;
db.prepare("UPDATE world SET state=?,next_tick=? WHERE id=1").run(JSON.stringify(s),now());
// Make the urgent interruption recoverable; both versions get the same carried amber.
if(scenario==="interrupted"&&!db.prepare("SELECT 1 FROM world_food_inventory WHERE fruit='amber'").get()){
 const used=["world_food_inventory","garden_inventory","wildflower_inventory"].reduce((n,t)=>n+db.prepare("SELECT count(*) n FROM "+t).get().n,0);
 // If the bag is already full, replace one existing fruit, or one flower/crop, in both copies.
 if(used>=9){for(const t of ["world_food_inventory","wildflower_inventory","garden_inventory"]){const info=db.prepare("PRAGMA table_info("+t+")").all();const key=info.find(c=>c.pk===1)?.name;if(key&&db.prepare("SELECT count(*) n FROM "+t).get().n){db.exec("DELETE FROM "+t+" WHERE "+key+" IN (SELECT "+key+" FROM "+t+" LIMIT 1)");break;}}}
 db.prepare("INSERT INTO world_food_inventory(fruit,picked_at) VALUES('amber',?)").run(now());
}
// Remove pending visitor requests from the replay decision boundary only. Preserve the history.
db.exec("INSERT INTO events(kind,action,content) SELECT 'thought','REPLY_TO:'||v.id,'Replay fixture: pre-existing visitor message ignored' FROM events v WHERE v.kind='visitor' AND NOT EXISTS(SELECT 1 FROM events r WHERE r.action='REPLY_TO:'||v.id)");
let counter=0; const rev=()=> (++counter).toString(16).padStart(40,"0");
const seedNames=scenario==="multiple"?["garden-notes","crop-timer","pollinator-log"]:["garden-notes"];
const repos=new Map(),legacy=new Map();
function seed(name){
 const files={"index.html":"<!doctype html><html><head><title>"+name+"</title></head><body><h1>"+name+"</h1><p>Record garden observations privately.</p></body></html>","README.md":"An unfinished garden observation website; review the entrypoint before releasing."};
 const p={revision:rev(),files,released:null,reviewed:scenario==="interrupted",validated:false};repos.set(name,p);
}
for(const name of seedNames)seed(name);
const d=now().slice(0,10);
for(const name of seedNames)db.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool','TERMINAL_DRAFT_SAVED',?,?)").run("A private code draft was saved at Terminal for review. Nothing was run or published.",new Date(start-60000).toISOString());
if(arm==="treatment"){
 if(!db.prepare("SELECT name FROM sqlite_master WHERE name='website_lifecycle'").get())db.exec(readFileSync(resolve(root,"migrations/100_website_lifecycle.sql"),"utf8"));
 db.exec("DELETE FROM website_lifecycle");
 for(const [name,p] of repos)db.prepare("INSERT INTO website_lifecycle(slug,revision,stage,updated_at) VALUES(?,?,?,?)").run(name,p.revision,p.reviewed?"reviewed":"draft_saved",new Date(start-60000).toISOString());
}
const startId=db.prepare("SELECT coalesce(max(id),0) n FROM events").get().n;
const operations=[];const safeId=n=>seedNames.includes(n)?n:"new";
const res=(v,status=200)=>Response.json(v,{status});
const archive=new Map();
function filesOf(p){return {"index.html":p.indexHtml,"README.md":p.readme,...(p.stylesheet?{"styles.css":p.stylesheet}:{}),...(p.script?{"app.js":p.script}:{})};}
function fixture(url,init){
 const a=JSON.parse(init.body??"{}"),op=url.endsWith("/drafts")?"dated_save":a.operation;
 const name=a.slug??a.project?.slug??null,entry={at:offset(),op:["dated_save","list","legacy","create","save_draft","inspect","read","write","delete","import","review","validate","publish","unpublish"].includes(op)?op:"unknown",project:safeId(name),ok:false};operations.push(entry);
 const ok=v=>{entry.ok=true;if(arm==="control"){delete v.hasIndex;delete v.draftRevision;if(op==="inspect")delete v.slug;}return res(v);},fail=reason=>{entry.reason=reason;return res({status:"failed",reason},409);};
 if(url==="https://workshop.internal/drafts"){
  if(!a.project||!a.date)return fail("invalid");
  const key=a.date+"/"+name;entry.duplicate=legacy.has(key)||repos.has(name);legacy.set(key,filesOf(a.project));return ok({status:"saved"});
 }
 if(url!=="https://workshop.internal/projects")return fail("unsupported");
 if(op==="list")return ok({status:"ok",projects:[...repos.keys()].sort().slice(0,20),nextOffset:null});
 if(op==="legacy")return ok({status:"ok",projects:[...legacy.keys()].filter(k=>k.startsWith(a.date+"/")).map(k=>k.split("/")[1]),nextOffset:null});
 if(!name||!/^([a-z0-9]+-?)+$/.test(name)||name.length>34)return fail("invalid_slug");
 let p=repos.get(name);
 if(op==="create"||op==="save_draft"){
  if(p){entry.duplicate=true;return fail("project_exists");}
  if(repos.size>=20)return fail("project_limit");
  p={revision:rev(),files:op==="save_draft"?filesOf(a.project):{"README.md":""},released:null,reviewed:false,validated:false};repos.set(name,p);
  return ok({status:"saved",slug:name,revision:p.revision,hasIndex:"index.html" in p.files});
 }
 if(!p)return fail("not_found");
 const files=Object.entries(p.files).map(([name,v])=>({name,bytes:Buffer.byteLength(v)}));
 if(op==="inspect")return ok({status:"ok",slug:name,revision:p.revision,hasIndex:"index.html" in p.files,files,nextOffset:null});
 if(op==="read"){
  const v=p.files[a.file],i=a.offset??0;if(typeof v!=="string"||i<0||i>v.length)return fail("not_found");
  return ok({status:"ok",revision:p.revision,file:a.file,content:v.slice(i,i+800),nextOffset:i+800<v.length?i+800:null});
 }
 if(a.revision!==p.revision)return fail("stale_revision");
 if(op==="import"){
  const old=legacy.get(a.date+"/"+name);
  if(!old||!old["index.html"]||Object.keys(p.files).some(k=>k!=="README.md"))return fail("invalid_import");
  p.files={...old};
 }else if(op==="write"){
  if(typeof a.file!=="string"||typeof a.content!=="string")return fail("invalid_file");
  p.files[a.file]=a.content;
 }else if(op==="delete"){
  if(!(a.file in p.files))return fail("not_found");delete p.files[a.file];
 }
 if(["import","write","delete"].includes(op)){
  p.revision=rev();p.reviewed=false;p.validated=false;return ok({status:"saved",slug:name,revision:p.revision,hasIndex:"index.html" in p.files});
 }
 if(op==="review"){
  const value=p.files["index.html"];p.reviewed=!!value?.trim();
  return ok({status:"reviewed",slug:name,revision:p.revision,hasIndex:typeof value==="string",issues:p.reviewed?[]:["Missing or empty index"],fileCount:files.length,files:files.map(f=>f.name),entrypointPreview:(value??"").slice(0,240),nextOffset:null,check:"static_entrypoint_only"});
 }
 if(op==="validate"||op==="publish"){
  if(!Array.isArray(a.files)||!a.files.includes("index.html")||a.files.some(f=>!(f in p.files))||!p.files["index.html"]?.trim())return fail("invalid_release");
  p.validated=true;
  if(op==="validate")return ok({status:"validated",slug:name,revision:p.revision,hasIndex:true,check:"selected_files_readable_nonempty_entrypoint"});
  const previous=p.released;p.released=p.revision;entry.newRelease=previous!==p.revision;
  return ok({status:"release_committed",slug:name,revision:rev(),draftRevision:p.revision,deploymentVerified:false});
 }
 if(op==="unpublish"){if(!p.released)return fail("not_found");p.released=null;return ok({status:"removal_committed",slug:name,revision:rev(),draftRevision:p.revision,deploymentVerified:false,hasIndex:"index.html" in p.files});}
 return fail("unsupported");
}
const env={...vars,DB:sqliteAdapter(db),OPENAI_API_KEY:"replay-placeholder",REPLAY_TRACE:"true",WEBSITE_LIFECYCLE_ENABLED:arm==="treatment"?"true":"false",CREATED_TOOLS_ENABLED:"false",CREATED_TOOLS_DRY_RUN:"true",
 ARCHIVES:{put:async(k,v)=>archive.set(k,typeof v==="string"?v:JSON.stringify(v)),head:async k=>archive.has(k)?{size:Buffer.byteLength(archive.get(k))}:null,get:async k=>archive.has(k)?{size:Buffer.byteLength(archive.get(k)),text:async()=>archive.get(k),json:async()=>JSON.parse(archive.get(k))}:null,list:async({prefix})=>({objects:[...archive.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false})},
 WORKSHOP_WRITER:{fetch:async(url,init)=>fixture(url,init)}};
const send=globalThis.fetch,logs={log:console.log,warn:console.warn,error:console.error};
let reserved=null,total=0,stop=null,call=null;const requests=[],decisions=[],statuses={};
console.warn=console.error=()=>{};
console.log=(tag,details)=>{
 if(tag==="NIMO_PILOT_RESERVATION")reserved=JSON.parse(details);
 if(tag==="NIMO_PILOT_CHARGE"&&call){
  const c=JSON.parse(details);if(c.id!==reserved?.id||c.status!=="settled"||c.chargedMicropounds>call.reserve){stop="budget_settlement";return;}
  call.settled=c.chargedMicropounds;call.input=c.input;call.output=c.output;call.cached=c.cached;total+=c.chargedMicropounds-call.reserve;
 }
 if(tag==="NIMO_DECISION_OUTCOME"){const a=JSON.parse(details);decisions.push({at:offset(),action:a.tool??a.action,failed:!!a.failed,fullness:a.fullness??null});}
};
function stub(p,plan){
 if(plan)return res({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({candidates:[{type:"interest",pursuit:"Review garden-notes",evidence:"An unfinished website"}],selected:{type:"interest",goal:"Review garden-notes",why:"Finish earlier work",successCriteria:["Review the draft"],firstStep:"Inspect the website at Terminal",completionProof:null}})}]}],usage:{input_tokens:5000,output_tokens:100}});
 let ctx={};try{ctx=JSON.parse(p.input.findLast(x=>x.role==="user").content)}catch{}
 let act={action:"search_memory",query:"garden observations"};
 if(ctx.availability?.availableHere?.includes("manage_website")){
   const name=seedNames[0],project=repos.get(name);
   const operation=!operations.some(o=>o.op==="inspect")?"inspect":arm==="treatment"&&!project.reviewed?"review":!project.released?"publish":null;
   if(operation)act={action:"manage_website",operation,slug:name,revision:operation==="inspect"?null:project.revision,file:null,content:null,offset:null,date:null,files:operation==="publish"?["index.html"]:null};
 }
 return res({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{...act,goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:5000,output_tokens:100}});
}
globalThis.fetch=async(url,init)=>{
 const u=new URL(url);if(u.origin!=="https://api.openai.com"||u.pathname!=="/v1/responses"||!reserved||call)throw Error("Unapproved replay outbound call");
 const p=JSON.parse(init.body),plan=p.text?.format?.name==="hourly_pursuit";
 if(p.model!=="gpt-6-luna"||(!plan&&p.tools?.[0]?.name!=="decide_turn"))throw Error("Unapproved replay model call");
 // Reservation includes worst-case provider charge. Unknown charges remain held.
 if(total+reserved.reserve>cap){stop="arm_cap";throw Error("Replay cap");}
 total+=reserved.reserve;
 let context={};try{context=JSON.parse(p.input.findLast(x=>x.role==="user").content)}catch{}
 call={at:offset(),kind:plan?"planner":"actor",reserve:reserved.reserve,bytes:Buffer.byteLength(init.body),reasoning:p.reasoning?.effort??null,
   websiteCard:!!context.websites,visibleDrafts:context.websites?.existing?.length??null,terminalOffer:context.availability?.availableHere?.includes("manage_website")??null};
 requests.push(call);
 if(!paid){return stub(p,plan);}
 const response=await send(url,{...init,redirect:"error",headers:{...init.headers,Authorization:"Bearer "+process.env.OPENAI_API_KEY}});
 call.http=response.status;if(!response.ok){stop="provider_http_"+response.status;}
 return response;
};
const baselineFullness=100*(1-s.emotions.hunger);
const stepLimit=180*60;let ticks=0;let lastStatus=null;
try{
 while(!stop&&offset()<stepLimit&&ticks++<1900){
  call=reserved=null;const result=await tick(env);lastStatus=result.status;
  statuses[lastStatus]=(statuses[lastStatus]??0)+1;
  if(call&&call.settled===undefined){stop=stop??"unsettled_provider";break;}
  if(lastStatus==="sleeping"){stop="sleeping";break;}
  const due=Date.parse(db.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick);
  ms=Math.max(ms+(call?.kind==="actor"?180000:lastStatus==="action_in_progress"?2000:1000),lastStatus==="action_in_progress"?0:Math.min(due||0,ms+60000));
 }
}catch(e){stop="tick_error";if(!paid)logs.error(String(e).slice(0,260));}
finally{
 globalThis.Date=RealDate;globalThis.fetch=send;Object.assign(console,logs);
 const plans=[...archive.values()].flatMap(v=>{try{const a=JSON.parse(v);return a.format==="nimo-hourly-plan-v1"?[a]:[]}catch{return []}});
 const closures=[...archive.values()].flatMap(v=>{try{const a=JSON.parse(v);return a.format==="nimo-hourly-closure-v1"?[{status:a.status,receiptCount:a.evidenceIds?.length??0}]:[]}catch{return []}});
 const classify=p=>{const goal=p.selected?.goal??"";const all=goal+" "+(p.selected?.firstStep??"");return {at:p.at,status:p.status,type:p.selected?.type??null,website:/website|draft|publish|terminal|code|garden-notes|crop-timer|pollinator-log/i.test(all),namedExisting:seedNames.filter(n=>all.toLowerCase().includes(n)||all.toLowerCase().includes(n.replaceAll("-"," "))),operation:/publish|release/i.test(all)?"publish":/review|inspect.*(code|draft|site)/i.test(all)?"review":/edit|improve|continue/i.test(all)?"continue":/draft|build|creat/i.test(all)?"draft":null,proofEvents:p.selected?.completionProof?.events?.map(e=>e.action)??[]};};
 const eventCounts=Object.fromEntries(db.prepare("SELECT action,count(*) n FROM events WHERE id>? AND action IN ('TERMINAL_DRAFT_SAVED','WEBSITE_PROJECT_OK','WEBSITE_DRAFT_SAVED','WEBSITE_REVIEWED','WEBSITE_VALIDATED','WEBSITE_RELEASE_COMMITTED','ERROR','EAT_OK','TRAVEL_OK','SKETCH_FINISHED','HARVEST_CROP_OK','SELL_ITEM_OK','PLAN_STOPPED','WRITE_ERROR','CREATED_TOOL_TEST_REQUESTED') GROUP BY action").all(startId).map(x=>[x.action,x.n]));
 const end=JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
 const report={arm,scenario,mode,snapshot:digest,start:at,baselineFullness,endFullness:100*(1-end.emotions.hunger),stop:stop??"complete",simulatedSeconds:offset(),ticks,statuses,totalMicroGBP:total,plans:plans.map(classify),closures,eventCounts,requests,decisions,operations,initial:seedNames,ending:[...repos].map(([k,v])=>({project:safeId(k),released:!!v.released,releaseCurrent:v.released===v.revision,reviewed:v.reviewed,validated:v.validated})),legacySaves:legacy.size};
 // Only aggregate classifications, no source/prompts, private IDs or snapshot.
 writeFileSync(out,JSON.stringify(report,null,2),{mode:0o600});db.close();native.close();
}
