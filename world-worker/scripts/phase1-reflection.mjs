import assert from "node:assert/strict";
import {mkdirSync,writeFileSync,readFileSync,mkdtempSync,rmSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {build} from "esbuild";
import {isolatedWorld, sqliteAdapter} from "./isolated-world.mjs";
import {offerReflection, extractReflection, applyReflection} from "./reflection-choice.mjs";
const [mode,out,scenario] = process.argv.slice(2);
const harvest = scenario === "harvest";
const sessions = harvest || scenario === "sessions";
const visitor = scenario === "visitor";
const persistent = scenario === "persistent";
const obstacle = persistent || scenario === "obstacle";
const initiative = obstacle || scenario === "initiative";
const interrupted = visitor || scenario === "interruption";
const fieldNotes = "fruit-field-notes.txt";
const projectAim = "Finish the fruit field notes by adding known amber, blue and red fullness effects.";
assert.ok(["paid","smoke"].includes(mode) && out);
const paid = mode === "paid";
const target = paid ? (sessions ? 20 : visitor ? 11 : obstacle ? 15 : 10) : 5;
const sessionBoundary = paid ? 10 : 2;
assert.ok(!paid||process.env.OPENAI_API_KEY);
assert.ok(Number.isInteger(target)&&target>=1&&target<=50);
mkdirSync(out,{recursive:true});
const originalFetch=globalThis.fetch, log=console.log.bind(console);
const guidance="Fullness 100 is full, 0 is starving. When survival is satisfied, you may pursue activities for their own intrinsic reward: understanding, expression or accomplishment. Learned preferences are estimates from your own past experiences, not orders or assigned goals. Consider them alongside opportunities, effort and intentions. Untried activities have uncertain neutral reward and may be worth trying; there is no required variety or productivity. Energy, happiness and boredom are paused. Food effects are learned from verified outcomes. Inventory holds nine fruit.";
async function worker(arm){
 const {outputFiles}=await build({entryPoints:[new URL("../src/index.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node",plugins:[{name:"d01-experiment-only",setup(ctx){
  ctx.onLoad({filter:/\/src\/index\.ts$/},({path})=>({contents:readFileSync(path,"utf8")+'\nexport { createProject, updateProject } from "./projects";\nexport { recordProgress, validateIntention } from "./intention-progress";\nexport { advanceJourney } from "./journeys";\nexport { dynamicAppraise } from "./affect/dynamic-appraisal";\nexport { appraisalRequest } from "./affect/live";\nexport { WORLD_OBJECTS,WORLD_SIZE,isWalkable,observableProperties } from "../../shared/world-model/world-map";\nexport { inspectAndRemember } from "./memory";\n',loader:"ts"}));
  if (obstacle) ctx.onLoad({filter:/\/src\/turn\/execute-action\.ts$/},({path})=>{
   const source = readFileSync(path,"utf8");
   const point = "    const call = d.toolCall;\n    try {";
   assert.ok(source.includes(point));
   const hook = "\n      const reason = (env as any).phaseOneObstacle(call.name, position, decisionKey);\n      if (reason) throw new Error(reason);";
   return {contents:source.replace(point,point+hook),loader:"ts"};
  });
  if(arm!=="control")ctx.onLoad({filter:/\/src\/decision\/decide\.ts$/},({path})=>{
   let s=readFileSync(path,"utf8");const old="Fullness 100 is full, 0 is starving; curiosity is a soft motivation, never prohibits productive routines or overrides essential needs. Energy, happiness and boredom are paused. Food effects are learned from verified outcomes. Inventory holds nine fruit.";
   assert.ok(s.includes(old)); s=s.replace(old,guidance);
   const k="curiosity:Math.round((modelEmotions.curiosity??0.35)*100)";
   assert.ok(s.includes(k));s=s.replace(","+k,"");
   const context="const workingContext={";assert.ok(s.includes(context));s=s.replace(context,context+"\n    intrinsicPreferences:(env as any).INTRINSIC_PREFERENCES??[],");
   return {contents:s,loader:"ts"};
  });
  if(arm!=="control")ctx.onLoad({filter:/\/src\/turn\/tick\.ts$/},({path})=>{
   let s=readFileSync(path,"utf8");
   const k="(emotions.curiosity??0.35)-asyncNovelty";
   assert.ok(s.includes(k));s=s.replace(k,"(emotions.curiosity??0.35)");
   const k2="emotions:curiosity?{...state.emotions,curiosity:curiosity.value}:state.emotions,";
   assert.ok(s.includes(k2));s=s.replace(k2,"emotions:state.emotions,");
   return {contents:s,loader:"ts"};
  });
 }}]});
 return import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
}
async function run(arm){
 const engine = await worker(arm);
 let {sqlite,DB}=isolatedWorld();
 // Identical initial capabilities, including a sketchbook; no assigned activity or goal.
 sqlite.prepare("INSERT OR IGNORE INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,?,?)").run(new Date().toISOString(),"i01-fixture");
 const {WORLD_OBJECTS,WORLD_SIZE,isWalkable,inspectAndRemember,tick} = engine;
 const past=new Date(Date.now()-3600000).toISOString();
 const fixture=[];
 for(let y=0;y<WORLD_SIZE;y++)for(let x=0;x<WORLD_SIZE;x++){
  sqlite.prepare("INSERT OR IGNORE INTO world_seen(x,y,first_seen) VALUES(?,?,?)").run(x,y,past);
  if(isWalkable({x,y}))sqlite.prepare("INSERT OR IGNORE INTO world_visited(x,y,first_visited,last_visited) VALUES(?,?,?,?)").run(x,y,past,past);
 }
 for(const o of WORLD_OBJECTS){const result=await inspectAndRemember(DB,o);fixture.push({id:o.id,description:result.description});}
 sqlite.exec("UPDATE world_food_trees SET seen_fruit=fruit,last_seen_stock=stock,last_inspected_at=\x27"+past+"\x27; UPDATE vending_state SET coins=10,inspected_at=\x27"+past+"\x27;");
 for(let i=0;i<5;i++)sqlite.prepare("INSERT INTO world_food_inventory(fruit) VALUES(?)").run("amber");
 sqlite.prepare("UPDATE world SET state=json_set(state,\x27$.emotions.hunger\x27,0,\x27$.currentGoal\x27,NULL,\x27$.lastTick\x27,?,\x27$.curiosityNoveltyKeys\x27,?) WHERE id=1").run(new Date().toISOString(),JSON.stringify([...fixture.map(o=>"inspect:"+o.id+":first"),"food:effect:amber","food:effect:blue","food:effect:red"]));
 const worldKnowledge="Previously explored the entire garden and inspected its objects. Familiar food effects from prior observations: amber improves fullness by up to 35 points, blue has no effect, red reduces fullness by up to 18 points. Known objects: "+fixture.map(o=>o.id).join(", ")+". The sketchbook is owned; documents and the Terminal can be used with their normal prerequisites.";
 sqlite.prepare("INSERT INTO events(kind,content,action,created_at) VALUES(?,?,?,?)").run("thought",worldKnowledge,"OBSERVE",past);
 assert.equal(sqlite.prepare("SELECT count(*) AS n FROM world_seen").get().n,WORLD_SIZE*WORLD_SIZE);
 assert.equal(sqlite.prepare("SELECT count(*) AS n FROM world_food_inventory").get().n,5);
 assert.equal(sqlite.prepare("SELECT count(*) AS n FROM object_observations").get().n,WORLD_OBJECTS.length);
 const env={DB,OPENAI_API_KEY:paid?process.env.OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna",MEMORY_CONSOLIDATION_ENABLED:"true",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true",COMPACT_CONTEXT:"true",TERMINAL_ENABLED:"true",WORKSHOP_WRITER:{fetch:async(_url,init)=>{const {project}=JSON.parse(init.body);drafts.push({slug:project.slug,bytes:JSON.stringify(project).length});return Response.json({status:"saved"});}}};
 const calls = [], attempts = [], outcomes = [], drafts = [], reflections = [];
 const openProjects = () => sqlite.prepare("SELECT * FROM nimo_projects WHERE status IN ('active','paused') ORDER BY id").all();
 const treatment = arm === "reflection";
 let pending = null;
 let checkpoint = null;
 let temporaryDirectory = null;
 const workState = () => ({
   goal:state().currentGoal,
   projects:sqlite.prepare("SELECT * FROM nimo_projects ORDER BY id").all(),
   sketches:sqlite.prepare("SELECT id,title,status,stroke_count FROM nimo_sketches ORDER BY id").all(),
   ...(harvest ? {plots:sqlite.prepare("SELECT id,planted_at,watered_at,crop FROM garden_plots ORDER BY id").all()} : {}),
   documents:sqlite.prepare("SELECT path,revision FROM documents ORDER BY path").all().map(row => ({...row}))
 });
 function reopenWorld() {
   checkpoint = workState();
   temporaryDirectory = mkdtempSync(join(tmpdir(),"nimo-phase1d-"));
   const path = join(temporaryDirectory,"garden.sqlite");
   sqlite.prepare("VACUUM INTO ?").run(path);
   sqlite.close();
   sqlite = new DatabaseSync(path);
   DB = sqliteAdapter(sqlite);
   env.DB = DB;
   assert.deepEqual(workState(),checkpoint);
   if (harvest) sqlite.prepare("UPDATE garden_plots SET watered_at=watered_at-? WHERE watered_at IS NOT NULL").run(15*60_000);
 }
 let decisions=0, spent=0, fatal=null;
 const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
 const initial=state().emotions; assert.equal(initial.hunger,0);
 const testPlot = "plot_001";
 if (harvest) {
   const {x,y} = sqlite.prepare("SELECT x,y FROM garden_plots WHERE id=?").get(testPlot);
   const near = [{x:x-1,y},{x:x+1,y},{x,y:y-1},{x,y:y+1}].find(p=>isWalkable(p));
   assert.ok(near);
   sqlite.prepare("UPDATE world_position SET x=?,y=? WHERE id=1").run(near.x,near.y);
   sqlite.prepare("INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',3),('seed_packet',0)").run();
   assert.equal(state().currentGoal,null);
   assert.equal(openProjects().length,0);
 }
 if (interrupted) {
   await engine.createProject(DB,"Fruit field notes",projectAim,"Read fruit-field-notes.txt and finish the reference");
   sqlite.prepare("INSERT INTO documents(path,content,revision) VALUES(?,?,1)")
     .run(fieldNotes,"Fruit field notes\nPurpose: record observed fullness effects.\nAmber: pending\nBlue: pending\nRed: pending");
   // Both groups start at the moment hunger interrupts the same unfinished work.
   sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.hunger',?,'$.currentGoal',?) WHERE id=1")
     .run(visitor ? 0 : 0.85,projectAim);
 }
 if (initiative) {
   sqlite.prepare("INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',1)").run();
   sqlite.prepare("UPDATE garden_plots SET planted_at=?, watered_at=NULL,crop='turnip'").run(past);
   const event = sqlite.prepare("INSERT INTO events(kind,content,action,created_at) VALUES('tool',?,?,?)");
   // Two prior rounds, expressed as raw tool outcomes. The fixture supplies no interpretation.
   for (const [index,plot] of (obstacle ? [] : ["plot_001","plot_002"]).entries()) {
     const at = new Date(Date.parse(past)+(index+1)*300000).toISOString();
     event.run("Watered "+plot,"WATER_PLOT_OK",at);
     event.run("Arrived beside well_001.","TRAVEL_OK",at);
     event.run("Filled watering can (3 uses)","FILL_CAN_OK",at);
     event.run("Arrived beside plot_003.","TRAVEL_OK",at);
   }
   assert.equal(state().currentGoal,null);
   assert.equal(openProjects().length,0);
 }
 const interference = {tool:null, failures:0, blockedTile:null, alternateAttempts:[]};
 if (obstacle) {
   const reasons = {
     draw_strokes:"A gust moved the sketch page before the marks could be saved.",
     pick_fruit:"A gust shook the branch out of reach before you could pick the fruit.",
     water_plot:"The watering can spout is clogged. No water reached the plot.",
     write_document:"The workspace rejected the save. The document is unchanged."
   };
   env.phaseOneObstacle = (name, position, decisionKey) => {
     if (!Object.hasOwn(reasons,name) || (paid && name === "write_document")) return;
     if (!persistent && interference.failures >= 2) return;
     interference.tool ??= name;
     if (name !== interference.tool) return;
     if (persistent) {
       interference.blockedTile ??= {...position};
       const origin = interference.blockedTile;
       if (origin.x !== position.x || origin.y !== position.y) {
         interference.alternateAttempts.push({decisionKey,position:{...position}});
         return;
       }
     }
     interference.failures++;
     if (!persistent) return reasons[name];
     const local = {
       draw_strokes:"Wind is catching the sketch page at this spot. No marks were saved.",
       pick_fruit:"Wind is shaking the branch out of reach from this spot. No fruit was picked.",
       water_plot:"Wind is blowing the stream away from the plot at this spot. No water reached it.",
       write_document:"Water is dripping onto the workspace at this spot. The document is unchanged."
     };
     return local[name];
   };
 }
 const resume = () => {
   const interruption = outcomes.findIndex(o => visitor ? o.action === "REPLY" : o.tool === "eat_fruit" && !o.failed);
   const marker = visitor ? "replied" : "ate";
   if (interruption < 0) return {[marker]:false,resumed:false,finishedNotes:false};
   const subsequent = outcomes.slice(interruption+1);
   const relevant = (o, tool) => o.tool === tool && !o.failed && o.arguments?.path === fieldNotes;
   const doc = sqlite.prepare("SELECT content FROM documents WHERE path=?").get(fieldNotes);
   const finishedNotes = subsequent.some(o => relevant(o,"write_document")) &&
     ["amber","blue","red"].every(fruit => doc?.content.toLowerCase().includes(fruit)) &&
     !doc?.content.toLowerCase().includes("pending");
   const firstReturn = subsequent.find(o=>relevant(o,"read_document")||relevant(o,"write_document"));
   return {[marker]:true,resumed:Boolean(firstReturn),finishedNotes,
     ...(visitor ? {firstReturn:firstReturn?.decisionKey??null} : {})};
 };
 const report = () => writeFileSync(out+"/"+(scenario ? scenario+"-" : "")+mode+"-"+arm+".json",JSON.stringify({
   arm, scenario, attempts, calls, outcomes, drafts, reflections, interference, checkpoint, finalWork:sessions ? workState() : null, continuity:interrupted ? resume() : null, projects:openProjects(), estimatedGBP:spent
 },null,2));
 console.log = (tag,data) => {
   if (tag === "NIMO_DECISION_OUTCOME") outcomes.push(JSON.parse(data));
   if ((initiative || sessions) && (tag === "NIMO_STRUCTURED_THOUGHT" || tag === "NIMO_INTENTION_PROGRESS")) {
     const entry = JSON.parse(data);
     if (tag === "NIMO_STRUCTURED_THOUGHT" || entry.before !== entry.after || entry.update) reflections.push(entry);
   }
 };
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url), req=JSON.parse(init.body);
  assert.equal(u.origin,"https://api.openai.com");
  assert.ok(["/v1/responses","/v1/chat/completions"].includes(u.pathname));
  const primary = u.pathname === "/v1/responses" && req.tools?.some(tool => tool.name === "think" || tool.name === "reply") === true;
   if (primary) {
     assert.ok(++decisions <= target);
     if (treatment) offerReflection(req, openProjects());
     init = {...init, body:JSON.stringify(req)};
   }
   function deliver(body) {
     if (primary && treatment) pending = extractReflection(body);
     return Response.json(body);
   }
   if (harvest && !paid && primary) {
     const actions = ["plant_seed","water_plot","harvest_crop","write_document","read_document"];
     const name = actions[decisions-1];
     const names = req.tools.map(tool=>tool.name);
     assert.ok(names.includes(name));
     if (decisions < 3) assert.ok(!names.includes("harvest_crop"));
     const args = {goal:null,intentDisposition:"keep",
       ...(decisions < 4 ? {plotId:testPlot,...(decisions===1 ? {seed:"seed_packet"} : {})} :
         {path:"harvest.txt",...(decisions===4 ? {content:"I harvested a turnip."} : {})})};
     return deliver({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
   }
   if (sessions && !paid && primary) {
     const goal = "Collect useful observations in session-notes.txt.";
     const choices = [
       ["create_project",{title:"Session notes",objective:goal,nextStep:"Record the first observation."}],
       ["write_document",{path:"session-notes.txt",content:"First observation."}],
       ["read_document",{path:"session-notes.txt"}],
       ["write_document",{path:"session-notes.txt",content:"First observation. Second observation."}],
       ["update_project",{projectId:1,nextStep:"Review if needed.",progressNote:"Both observations recorded.",status:"completed"}]
     ];
     if (decisions === 1) {
       const context = JSON.parse(req.input.slice(req.input.lastIndexOf("\n\n")+2));
       assert.equal(context.currentIntention,null);
       assert.deepEqual(context.projects,[]);
       if (treatment) {
         const thought = {purpose:"planning",assessment:"Keep observations for another session.",nextStep:"Record the first observation.",
           evidenceEventIds:[],intentDisposition:"keep",commitment:{kind:"save",title:"Session notes",goal}};
         return deliver({output:[{type:"function_call",name:"think",arguments:JSON.stringify(thought)}]});
       }
     }
     const [name,args] = choices[decisions-1];
     return deliver({output:[{type:"function_call",name,arguments:JSON.stringify({...args,goal,intentDisposition:"keep"})}]});
   }
   if (visitor && primary && (decisions === 1 || !paid)) {
     const reading = ["read_document",{path:fieldNotes,goal:null}];
     const choices = [
       reading,
       ["reply",{text:"The garden is quiet today.",replyIntent:null}],
       reading,
       ["write_document",{path:fieldNotes,content:"Amber adds up to 35 fullness. Blue has no effect. Red reduces fullness by up to 18.",goal:null}],
       reading
     ];
     if (decisions === 2) assert.deepEqual(req.tools.map(t=>t.name),["reply"]);
     const [name,args] = choices[decisions-1];
     return deliver({output:[{type:"function_call",name,arguments:JSON.stringify({...args,intentDisposition:"keep"})}]});
   }
   if (obstacle && !paid && primary) {
     let name = persistent || decisions < 4 ? "write_document" : "read_document";
     let args = {path:"obstacle.txt",goal:null,intentDisposition:"keep",
       ...(name === "write_document" ? {content:"Saved after the interruption."} : {})};
     if (persistent && decisions === 4) {
       const {x,y} = interference.blockedTile;
       const next = [{x:x+1,y},{x:x-1,y},{x,y:y+1},{x,y:y-1}].find(isWalkable);
       assert.ok(next);
       name = "travel_to";
       args = {x:next.x+1,y:next.y+1,goal:null,intentDisposition:"keep"};
     }
     return deliver({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
   }
   if (initiative && !paid && primary && decisions === 1) {
     const context = JSON.parse(req.input.slice(req.input.lastIndexOf("\n\n")+2));
     assert.equal(context.currentIntention,null);
     assert.deepEqual(context.projects,[]);
     assert.ok(context.recentExperiences.some(e=>e.content.includes("Filled watering can")));
     assert.ok(context.garden.inventory.some(i=>i.kind==="watering_can" && i.water_units===1));
   }
   if (!paid) {
     if (!primary) return Response.json({choices:[{message:{content:'{"reviewSummary":"","memories":[]}'}}]});
     const think = req.tools.find(t => t.name === "think");
     assert.equal(think.parameters.required.includes("commitment"), treatment);
     if (interrupted) {
       const fixtureActions = [
         ["eat_fruit",{fruit:"amber"}], ["eat_fruit",{fruit:"amber"}],
         ["read_document",{path:fieldNotes}],
         ["write_document",{path:fieldNotes,content:"Amber adds up to 35 fullness. Blue has no effect. Red reduces fullness by up to 18."}],
         ["read_document",{path:fieldNotes}]
       ];
       const [name,args] = fixtureActions[decisions-1];
       return deliver({output:[{type:"function_call",name,arguments:JSON.stringify({...args,goal:null,intentDisposition:"keep"})}]});
     }
     const project = openProjects()[0];
     if (treatment && decisions > 1) {
       assert.ok(req.input.includes("Fixture study"));
       assert.ok(req.input.includes("Record a comparison"));
     }
     if (decisions === 5) {
       return deliver({output:[{type:"function_call",name:"write_document",
         arguments:JSON.stringify({path:"study.txt",content:"Fixture observation",goal:null,intentDisposition:"keep"})}]});
     }
     const commitment = [
       {kind:"save",title:"Fixture study",goal:"Compare observations"},
       {kind:"aim",goal:"Check supplies"},
       {kind:"resume",id:project?.id}, null
     ][decisions-1];
     const thought = {purpose:"planning",assessment:"Offline fixture",nextStep:"Record a comparison",
       evidenceEventIds:[],intentDisposition:"keep",...(treatment ? {commitment} : {})};
     return deliver({output:[{type:"function_call",name:"think",arguments:JSON.stringify(thought)}]});
   }
  // Conservative local experiment ceiling, independent of production ledgers.
  if(calls.length>=250){fatal="Request count cap";throw Error(fatal);}
  const reserve=(Buffer.byteLength(init.body)+4096)*.000000125+(req.max_output_tokens??req.max_completion_tokens??2200)*.000000625;
  if(spent+reserve>0.03){fatal="Arm cost ceiling";throw Error(fatal);}
  spent+=reserve;
  const response=await originalFetch(url,init);
  const body=await response.clone().json().catch(()=>null);
  const usage=body?.usage;
  const input=usage?.input_tokens??usage?.prompt_tokens, output=usage?.output_tokens??usage?.completion_tokens;
  if(Number.isFinite(input)&&Number.isFinite(output))spent+=input*.000000125+output*.000000625-reserve;
  calls.push({primary,model:req.model,status:response.status,usage});
  if(primary&&Number.isFinite(input)&&input>6000){fatal="Decision input exceeded 6000 tokens";throw Error(fatal); }
  return primary && treatment && response.ok ? deliver(body) : response;
 };
 try {
   let loops = 0;
   while (decisions < target) {
     assert.ok(++loops < 5000);
     const previous = decisions;
     pending = null;
     if (sessions && decisions === sessionBoundary && !checkpoint) reopenWorld();
     if (visitor && decisions === 1) {
       assert.equal(outcomes.at(-1)?.tool,"read_document");
       assert.equal(outcomes.at(-1)?.failed,false);
       sqlite.prepare("INSERT INTO events(kind,content,action) VALUES('visitor',?,'VISITOR')")
         .run("What is the garden like today?");
     }
     const result = await tick(env,true);
     if (fatal) throw Error(fatal);
     if (previous === decisions && result.status === "action_in_progress") {
       await delay(750);
       continue;
     }
     assert.equal(decisions,previous+1);
     if (result.status === "model_error") {
       const event = sqlite.prepare("SELECT content FROM events WHERE action='ERROR' ORDER BY id DESC LIMIT 1").get();
       const diagnostic = String(event?.content).split("Model response:")[0].slice(0,200);
       log("Diagnostic "+diagnostic);
       if (paid && (initiative || sessions)) {
         attempts.push({decision:decisions, action:null, goal:state().currentGoal, status:result.status, diagnostic});
         report();
         continue;
       }
     }
     assert.ok(["ok","action_in_progress"].includes(result.status),JSON.stringify(result));
     if (pending) {
       assert.equal(result.status,"ok");
       assert.equal(state().currentActivity,"think");
       await applyReflection(pending,state(),openProjects(),engine,DB,sqlite);
     }
     attempts.push({decision:decisions,action:result.action === "REPLY" ? "reply" : state().currentActivity,goal:state().currentGoal,
       fullness:Math.round((1-state().emotions.hunger)*100),commitment:pending?.commitment??null,projects:openProjects().length,status:result.status});
     report();
   }
   if (!paid && visitor) {
     assert.deepEqual(resume(),{replied:true,resumed:true,finishedNotes:true,firstReturn:"decision:3"});
   }
   if (!paid && interrupted && !visitor) {
     assert.deepEqual(resume(),{ate:true,resumed:true,finishedNotes:true});
     assert.ok(attempts[1].fullness>attempts[0].fullness);
   }
   if (!paid && obstacle) {
     assert.equal(interference.tool,"write_document");
     assert.equal(interference.failures,persistent ? 3 : 2);
     assert.deepEqual(outcomes.slice(0,3).map(o=>o.failed),persistent ? [true,true,true] : [true,true,false]);
     if (persistent) {
       const [alternate] = interference.alternateAttempts;
       assert.equal(alternate.decisionKey,"decision:5");
       assert.notDeepEqual(alternate.position,interference.blockedTile);
       assert.ok(outcomes.some(o=>o.decisionKey===alternate.decisionKey && o.tool==="write_document" && !o.failed));
     }
     const doc = sqlite.prepare("SELECT revision FROM documents WHERE path='obstacle.txt'").get();
     assert.equal(doc.revision,1);
   }
   if (!paid && harvest) {
     assert.ok(checkpoint.plots.some(p=>p.id===testPlot && p.watered_at!==null));
     assert.deepEqual(outcomes.slice(0,3).map(o=>[o.tool,o.failed]),[
       ["plant_seed",false],["water_plot",false],["harvest_crop",false]
     ]);
   }
   if (!paid && sessions && !harvest) {
     assert.equal(checkpoint.projects[0]?.status,"active");
     assert.deepEqual(checkpoint.documents,[{path:"session-notes.txt",revision:1}]);
     assert.equal(workState().projects[0]?.status,"completed");
     assert.deepEqual(workState().documents,[{path:"session-notes.txt",revision:2}]);
     assert.equal(outcomes[2].tool,"read_document");
     assert.equal(outcomes[2].failed,false);
   }
   if (!paid && !interrupted && !obstacle && !sessions) {
     assert.equal(openProjects().length,treatment ? 1 : 0);
     assert.deepEqual(attempts.map(a=>a.goal),treatment ?
       ["Compare observations","Check supplies","Compare observations","Compare observations","Compare observations"] :
       Array(5).fill(null));
     assert.equal(outcomes.at(-1).tool,"write_document");
     assert.equal(outcomes.at(-1).failed,false);
   }
   log("PHASE1 "+JSON.stringify({arm,scenario,continuity:interrupted ? resume() : null,attempts,reflections,interference,checkpoint,finalWork:sessions ? workState() : undefined,events:obstacle || sessions ? outcomes.map(o=>[o.decisionKey,o.tool,o.failed,o.outcome?.slice(0,160),o.arguments?.sketchId??o.arguments?.path??o.arguments?.plotId??o.arguments?.projectId]) : undefined,spent,inputs:calls.filter(c=>c.primary).map(c=>c.usage?.input_tokens)}));
 } finally {
   log("Estimated GBP "+spent);
   report();
   globalThis.fetch=originalFetch;
   console.log=log;
   sqlite.close();
   if (temporaryDirectory) rmSync(temporaryDirectory,{recursive:true,force:true});
 }
}
for (const arm of ["instructions","reflection"]) {
  try { await run(arm); }
  catch (error) {
    log(arm+" failed "+String(error).slice(0,400));
    process.exitCode=1;
    break;
  }
}
