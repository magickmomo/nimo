import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
const root=fileURLToPath(new URL("../",import.meta.url));
const meal=(fruit,beforeFullness,afterFullness,censored=false)=>JSON.stringify({fruit,beforeFullness,afterFullness,censored});
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
async function loadTs(path){
 const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL(path,import.meta.url))],bundle:true,write:false,format:"esm",platform:"node"});
 return import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
}

test("only verified tool outcomes are eligible evidence",async()=>{
 const {eligibleEvent}=await loadTs("../src/memory/validate-memory-proposals.ts");
 assert.equal(eligibleEvent({id:1,created_at:"2026-11-20T20:00:00Z",action:"ORACLE_ANSWER",content:"Science"}),false);
 assert.equal(eligibleEvent({id:2,created_at:"2026-11-20T20:00:00Z",action:"THINK",content:"I believe"}),false);
 assert.equal(eligibleEvent({id:3,kind:"tool",created_at:"2026-11-20T20:00:00Z",action:"SELL_ITEM_OK",content:"Sold crop"}),true);
 assert.equal(eligibleEvent({id:4,kind:"tool",created_at:"2026-11-20T20:00:00Z",action:"WRITE_ERROR",content:"Sale conflict"}),true);
 for(const [index,action] of ["FLOWERS_PICKED","FLOWER_SEED_PLANTED","FLOWER_DISCARDED"].entries()){
  assert.equal(eligibleEvent({id:5+index,kind:"tool",created_at:"2026-11-22T08:00:00Z",action,content:"Confirmed flower action"}),true,action);
  assert.equal(eligibleEvent({id:9+index,kind:"tool",created_at:"2026-11-22T08:00:00Z",action,content:""}),false,"Empty outcome is not evidence");
 }
 assert.equal(eligibleEvent({id:15,kind:"thought",created_at:"2026-11-22T08:00:00Z",action:"FLOWERS_PICKED_FAILED",content:"Attempt failed"}),false);
});

test("LLM consolidation may save no memories, and rejects unsupported claims",async()=>{
 const {validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=[{id:10,kind:"tool",action:"SELL_ITEM_OK",content:"SELL_ITEM OK: Sold crop",created_at:"2026-11-20T20:00:00Z"}];
 const known=[{id:1,subject:"world:store:crop-sale",statement:"Earlier attempt failed",category:"experience",status:"tentative"}];
 assert.deepEqual(validatedProposals({memories:[]},events,known),[]);
 const valid={operation:"update",subject:"world:store:crop-sale",statement:"A later crop sale succeeded after earlier failures.",category:"experience",confidence:0.75,evidenceIds:[10]};
 assert.deepEqual(validatedProposals({memories:[valid]},events,known),[valid]);
 assert.throws(()=>validatedProposals({memories:[{...valid,evidenceIds:[999]}]},events,known),/event IDs/);
 assert.deepEqual(validatedProposals({memories:[{...valid,operation:"create"}]},events,known),[valid]);
 assert.throws(()=>validatedProposals({memories:[{...valid,category:"food"}]},events,known),/category/);
 assert.throws(()=>validatedProposals({memories:[{...valid,subject:"oracle:question:100"}]},events,known),/subject/);
 assert.throws(()=>validatedProposals({memories:[valid,valid]},events,known),/Duplicate/);
 assert.throws(()=>validatedProposals({memories:[{...valid,evidenceIds:[]}]},events,known),/event IDs/);
});

test("model update of absent subject becomes a create, preserving citations and confidence",async()=>{
 const {validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=[{id:6513,kind:"tool",action:"SELL_ITEM_OK",content:"Sold harvested crop for 3 coins",created_at:"2026-11-20T21:47:21Z"},
 {id:6518,kind:"tool",action:"OBJECT_NOTE_OK",content:"Recorded sale results",created_at:"2026-11-20T21:49:12Z"}];
 const existing=[{id:1,subject:"fruit:amber",statement:"Amber helps fullness",category:"food",status:"tentative"}];
 const proposed={operation:"update",subject:"experience:produce-sale",statement:"A crop sold for three coins.",
  category:"experience",confidence:0.8,evidenceIds:[6513,6518]};
 assert.deepEqual(validatedProposals({memories:[proposed]},events,existing),
  [{...proposed,operation:"create"}]);
 assert.throws(()=>validatedProposals({memories:[{...proposed,subject:"unscoped"}]},events,existing),/subject/);
 assert.throws(()=>validatedProposals({memories:[{...proposed,evidenceIds:[999]}]},events,existing),/event IDs/);
});

test("recorded reflections can support memories of reflections, but fabricated evidence IDs are rejected",async()=>{
 const {validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=[
  {id:20,kind:"thought",action:"THINK",content:"I want to explore a composition",created_at:"2026-11-20T21:01:00Z"},
  {id:21,kind:"tool",action:"SKETCH_FINISHED",content:"Finished drawing #90",created_at:"2026-11-20T21:02:00Z"}
 ];
 const proposal={operation:"create",subject:"world:creative:exploration",
   statement:"I explored an idea by finishing a drawing and reflecting on it.",
   category:"experience",confidence:0.55,evidenceIds:[20,21]};
 assert.deepEqual(validatedProposals({memories:[proposal]},events,[]),[proposal]);
 assert.throws(()=>validatedProposals({memories:[{...proposal,evidenceIds:[20,999]}]},events,[]),/event IDs/);
 assert.throws(()=>validatedProposals({memories:[{...proposal,evidenceIds:[]}]},events,[]),/event IDs/);
});

test("invalid evidence diagnostics identify the affected subject and IDs",async()=>{
 const {validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=[{id:6402,kind:"tool",action:"EAT_OK",content:"Observed fullness increase",created_at:"2026-11-20T21:07:00Z"}];
 const proposal={operation:"create",subject:"world:fruit:amber",statement:"Amber fruit restored my fullness.",
  category:"food",confidence:0.6,evidenceIds:[6402,9999]};
 assert.throws(()=>validatedProposals({memories:[proposal]},events,[]),/world:fruit:amber cites event IDs outside the review hour: 9999/);
 assert.throws(()=>validatedProposals({memories:[{...proposal,evidenceIds:[]}]},events,[]),/world:fruit:amber must cite 1/);
});

test("hourly review accepts up to twelve genuine citations but rejects fabricated or excessive IDs",async()=>{
 const {validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=Array.from({length:13},(_,i)=>({
  id:6402+i,kind:"tool",action:"EAT_OK",
  content:"A verified fruit action "+i,outcome_json:meal("amber",20,55),created_at:"2026-11-20T21:07:00.000Z"
 }));
 const base={operation:"update",subject:"fruit:amber",
  statement:"Amber fruit repeatedly helped restore fullness and could be sold.",
  category:"food",confidence:0.8,evidenceIds:events.slice(0,10).map(e=>e.id)};
 const known=[{id:1,subject:"fruit:amber",statement:"Amber helps fullness",
  category:"food",status:"tentative"}];
 assert.deepEqual(validatedProposals({memories:[base]},events,known),[{...base,statement:"Ate amber fruit. Fullness 20% → 55% (+35 percentage points)."}]);
 assert.throws(()=>validatedProposals({memories:[{...base,evidenceIds:events.map(e=>e.id)}]},events,known),/1–12/);
 assert.throws(()=>validatedProposals({memories:[{...base,evidenceIds:[6402,999999]}]},events,known),/outside the review hour/);
});

test("four model proposals do not invalidate the hour; Oracle-only research is omitted",async()=>{
 const {validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=[
  {id:6402,kind:"tool",action:"EAT_OK",content:"Amber fruit improved fullness",outcome_json:meal("amber",10,45),created_at:"2026-11-20T21:01:00Z"},
  {id:6404,kind:"tool",action:"SKETCH_FINISHED",content:"Finished drawing #89",created_at:"2026-11-20T21:03:00Z"},
  {id:6410,kind:"tool",action:"ORACLE_ASK",content:"Asked about animal play",created_at:"2026-11-20T21:05:00Z"},
  {id:6413,kind:"tool",action:"ORACLE_ANSWER",content:"Animal play answer",created_at:"2026-11-20T21:06:00Z"},
  {id:6414,kind:"thought",action:"THINK",content:"The Oracle's answer differentiates play from exploration",created_at:"2026-11-20T21:07:00Z"},
  {id:6440,kind:"tool",action:"ORACLE_ASK",content:"Asked about cognition",created_at:"2026-11-20T21:08:00Z"},
  {id:6444,kind:"tool",action:"ORACLE_ANSWER",content:"Attention versus awareness",created_at:"2026-11-20T21:09:00Z"},
  {id:6446,kind:"thought",action:"THINK",content:"Oracle research differentiates attention and awareness",created_at:"2026-11-20T21:10:00Z"}
 ];
 const known=[{id:1,subject:"fruit:amber",statement:"Fruit helped with hunger",category:"food",status:"tentative"}];
 const p=(subject,statement,category,evidenceIds,operation="create")=>({subject,statement,category,evidenceIds,operation,confidence:0.7});
 const fruit=p("fruit:amber","Amber fruit relieves hunger", "food",[6402],"update");
 const sketches=p("art:abstract-sketches","Completed several abstract sketches","experience",[6404]);
 const play=p("animal:play","Oracle research distinguishes animal play behaviors","experience",[6410,6413,6414]);
 const awareness=p("cognition:awareness","Oracle research distinguishes attention and awareness","experience",[6440,6444,6446]);
 assert.deepEqual(validatedProposals({memories:[fruit,sketches,play,awareness]},events,known,()=>{}),[{...fruit,statement:"Ate amber fruit. Fullness 10% → 45% (+35 percentage points)."},sketches]);
 assert.throws(()=>validatedProposals({memories:[{...fruit,evidenceIds:[999]}]},events,known),/outside the review hour/);
});

test("extra independently grounded proposals are bounded to three",async()=>{
 const {validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=Array.from({length:4},(_,i)=>({id:i+1,kind:"tool",action:"SKETCH_FINISHED",
  content:"Finished drawing",created_at:"2026-11-20T21:00:00Z"}));
 const items=events.map((e,i)=>({operation:"create",subject:"sketch:study-"+i,
   statement:"Completed abstract study "+i,category:"experience",confidence:0.6,evidenceIds:[e.id]}));
 assert.deepEqual(validatedProposals({memories:items},events,[]),items.slice(0,3));
});

test("recall favours current context, not merely the newest memory",async()=>{
 const {selectRelevantMemories}=await loadTs("../src/memory/personal-memory-recall.ts");
 const memory=(subject,statement)=>({subject,statement,category:"experience",status:"tentative",confidence:0.75,evidence_count:1});
 const records=[
   memory("world:garden:planting","Planting worked with an empty plot"),
   memory("world:store:crop-sale","A crop sale succeeded"),
   memory("inventory_capacity","Free a slot when full"),
   memory("fruit:amber","Amber fruit helps fullness"),
 ];
 const result=selectRelevantMemories(records,{goal:"Sell my harvested crop",activity:"At the general store",visibleObjectIds:["store_001"],availableActions:["sell_item"]});
 assert.equal(result[0].subject,"world:store:crop-sale");
 assert.ok(result.length<=3);
 const none=selectRelevantMemories(records,{goal:null,activity:null,visibleObjectIds:[],availableActions:[]});
 assert.equal(none.length,0);
});

test("hourly cursor migration preserves the old journal and is idempotent",()=>{
 const py=`
import sqlite3,sys,pathlib
root=pathlib.Path(sys.argv[1]);db=sqlite3.connect(':memory:')
db.execute('CREATE TABLE events(id INTEGER PRIMARY KEY,created_at TEXT,action TEXT,content TEXT)')
db.execute("INSERT INTO events(id,created_at,action,content) VALUES(1,'2020-01-01T01:00:00.000Z','WRITE_ERROR','Sale conflict')")
db.execute("INSERT INTO events(id,created_at,action,content) VALUES(2,strftime('%Y-%m-%dT%H:30:00.000Z','now'),'SELL_ITEM_OK','Sold crop')")
migration=(root/'migrations/025_personal_memory_consolidation.sql').read_text()
db.executescript(migration);db.executescript(migration)
assert db.execute('SELECT COUNT(*) FROM personal_memory_cursor').fetchone()[0]==1
cursor=db.execute('SELECT last_event_id,last_completed_hour FROM personal_memory_cursor').fetchone()
assert cursor[0]==1,cursor # Initial cursor excludes the still-in-progress hour
assert cursor[1] is not None,cursor
db.execute('UPDATE personal_memory_cursor SET last_event_id=75 WHERE id=1')
db.executescript(migration)
assert db.execute('SELECT last_event_id FROM personal_memory_cursor WHERE id=1').fetchone()[0]==75
assert db.execute('SELECT COUNT(*) FROM events').fetchone()[0]==2
print('Safe and repeatable hourly cursor')
`;
 const r=spawnSync("python3",["-c",py,root],{encoding:"utf8"});
 assert.equal(r.status,0,r.stderr||r.stdout);
});

test("thoughts support reflections and cannot by themselves verify a physical outcome",async()=>{
 const {validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=[{id:1,kind:"thought",action:"WRITE_JOURNAL",content:"I prefer to look around in the morning."}];
 const proposal={operation:"create",kind:"reflective",subject:"habit:exploring",
   statement:"I enjoy looking around in the morning.",category:"experience",confidence:0.65,evidenceIds:[1]};
 assert.deepEqual(validatedProposals({memories:[proposal]},events,[]),[proposal]);
 assert.throws(()=>validatedProposals({memories:[{...proposal,kind:"semantic"}]},events,[]),/requires verified evidence/);
});

test("replay the stuck live prompt: a learned food effect earns one of three recall slots at 0% fullness",async()=>{
 const {selectRelevantMemories}=await loadTs("../src/memory/personal-memory-recall.ts");
 const record=(id,subject,statement,category="experience",status="tentative",evidence_count=2)=>
  ({id,subject,statement,category,status,evidence_count,confidence:.8});
 const memories=[
  record(207,"navigation:travel_to_various_natural_objects_confirmed","Travel beside tree_005, rock_001, and shrub_001 was successful."),
  record(204,"object:tree_003_characteristics_and_location","Travel beside tree_003 is reliably achievable.","object"),
  record(205,"strategy:avoid_redundant_travel_after_complete_inspection_and_picking_unavailable","Repeating travel is unproductive. Set a fresh nearby nature walk or creative activity."),
  record(169,"food:amber_fruit_effectiveness_for_fullness_restoration","Eating amber fruit reliably restores fullness significantly, as observed when fullness increased from about 66.21% to 100% after consumption.","food","established"),
 ];
 const ctx={goal:"Take a gentle walk and notice a new nearby natural feature.",activity:"travel_to_object",
  visibleObjectIds:["tree_005","tree_003","rock_001","shrub_001"],availableActions:["travel_to_object","inspect","eat_fruit"],
  carriedFruits:["amber"],needs:["fullness","hunger"],recent:["TRAVEL OK beside tree_005 and tree_003","Arrived beside shrub_001"],
  lastSeenFoodSources:[{id:"tree_004",fruit:"amber"}]};
 const normal=selectRelevantMemories(memories,{...ctx,fullness:.6});
 const critical=selectRelevantMemories(memories,{...ctx,fullness:0});
 assert.deepEqual(critical.map(m=>m.id),[169,...normal.filter(m=>m.id!==169).slice(0,2).map(m=>m.id)]);
 assert.equal(critical.length,3);
 assert.notEqual(normal[0].id,169);
 assert.equal(selectRelevantMemories(memories,{...ctx,fullness:.15})[0].id,169);
 assert.deepEqual(selectRelevantMemories(memories,{...ctx,fullness:0},0),[]);
 assert.equal(ctx.goal,"Take a gentle walk and notice a new nearby natural feature.");
});

test("food recall uses learned effects, prefers carried food, and falls back to a last-seen source",async()=>{
 const {criticalFoodRecall}=await loadTs("../src/memory/personal-memory-recall.ts");
 const m=(id,fruit,statement,status="established",evidence_count=4,confidence=.8)=>
  ({id,subject:"food:"+fruit,category:"food",statement,status,evidence_count,confidence});
 const memories=[
  m(1,"red","Red fruit does not restore fullness."),
  m(2,"blue","Eating blue fruit raised fullness.","tentative"),
  m(3,"green","Green fruit restores fullness.","established",0),
  m(4,"purple","Purple fruit restores fullness."),
  m(5,"amber","Amber fruit restores fullness.","established",10,.9),
  m(6,"red","Red fruit lowers fullness."),
 ];
 const base={goal:null,activity:null,visibleObjectIds:[],availableActions:[],fullness:0,
  lastSeenFoodSources:[{id:"tree_004",fruit:"amber"}]};
 assert.equal(criticalFoodRecall(memories,{...base,carriedFruits:["red","blue","green","purple"]})?.id,4);
 assert.equal(criticalFoodRecall(memories,{...base,carriedFruits:[]})?.id,5);
 assert.equal(criticalFoodRecall(memories,{...base,carriedFruits:["red","blue","green"],lastSeenFoodSources:[]}),null);
 assert.equal(criticalFoodRecall(memories,{...base,fullness:.16,carriedFruits:["purple"]}),null);
});

test("critical recall recognizes the measured meals that consolidation saves",async()=>{
 const {criticalFoodRecall,selectRelevantMemories}=await loadTs("../src/memory/personal-memory-recall.ts");
 const {describeMeal}=await loadTs("../src/memory/measured-outcome.ts");
 const measured=(fruit,beforeFullness,afterFullness,censored=false)=>describeMeal({fruit,beforeFullness,afterFullness,censored});
 const food=(id,statement,overrides={})=>({id,subject:"food:fruit",category:"food",status:"established",
  evidence_count:8,confidence:.8,statement,...overrides});
 const amber=food(169,measured("amber",16.79,51.79));
 const context={goal:"Complete the open-grass sketch",activity:"draw_strokes",fullness:0,visibleObjectIds:[],
  availableActions:["draw_strokes","travel_to_object"],carriedFruits:[],
  lastSeenFoodSources:[{id:"tree_004",fruit:"amber"}]};
 const sketch=[1,2,3].map(id=>food(id,"Draw strokes to complete the open-grass sketch.",{category:"experience"}));
 assert.equal(amber.statement,"Ate amber fruit. Fullness 16.79% → 51.79% (+35 percentage points).");
 assert.deepEqual(selectRelevantMemories([...sketch,amber],context).map(m=>m.id),[169,1,2]);
 assert.deepEqual(selectRelevantMemories([...sketch,amber],{...context,fullness:.16}).map(m=>m.id),[1,2,3]);

 const loss=food(4,measured("red",14.25,0,true));
 const flat=food(5,measured("blue",14.25,14.25));
 const boundary=food(6,measured("red",0,0,true));
 const mismatched=food(7,"Ate red fruit. Fullness 22% → 4% (+18 percentage points).");
 const tentative=food(8,amber.statement,{status:"tentative"});
 const unsupported=food(9,amber.statement,{evidence_count:0});
 const withoutSource={...context,carriedFruits:["red","blue"],lastSeenFoodSources:[]};
 assert.equal(criticalFoodRecall([loss,flat,boundary,mismatched,amber],withoutSource),null);
 assert.equal(criticalFoodRecall([tentative,unsupported],context),null);
 const mixed=food(10,loss.statement+" "+amber.statement);
 assert.equal(criticalFoodRecall([mixed],withoutSource),null);
 assert.equal(criticalFoodRecall([mixed],context)?.id,10);
});

test("a completed meal is rendered and saved as measured, not as an LLM success claim",async()=>{
 const {reviewExperience,validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=[
  {id:12102,kind:"tool",action:"EAT_OK",content:"EAT OK: red fruit successfully eaten",outcome_json:meal("red",22.18,4.18)},
  {id:12103,kind:"tool",action:"EAT_OK",content:"Ate fruit successfully",outcome_json:meal("red",0,0,true)},
 ];
 const observed=reviewExperience(events[0]);
 assert.equal(observed.action,"eat_fruit");
 assert.equal(observed.verified,true);
 assert.equal(observed.text,"Ate red fruit. Fullness 22.18% → 4.18% (-18 percentage points).");
 assert.deepEqual(observed.outcome,JSON.parse(events[0].outcome_json));
 const proposal={operation:"create",subject:"food:red",category:"food",
  statement:"Red fruit successfully relieved hunger.",kind:"semantic",confidence:0.85,evidenceIds:[12102,12103]};
 const [saved]=validatedProposals({memories:[proposal]},events,[]);
 assert.equal(saved.statement,observed.text+" Ate red fruit. Fullness 0% → 0% (0 percentage points). The meter reached a boundary; the underlying change may be larger.");
 assert.throws(()=>validatedProposals({memories:[proposal]},[events[0],{...events[1],outcome_json:"{}"}],[]),/missing a measured outcome/);
});

test("picking and an intention to eat do not establish an effect on fullness",async()=>{
 const {validatedProposals}=await loadTs("../src/memory/validate-memory-proposals.ts");
 const events=[
  {id:12112,kind:"thought",action:"THINK",content:"I'll pick red fruit to address hunger."},
  {id:12113,kind:"tool",action:"PICK_OK",content:"PICK OK: red from tree_003 (inventory capacity 9)."},
 ];
 const [saved]=validatedProposals({memories:[{operation:"create",subject:"food:red",
  category:"food",statement:"Gathering red fruit effectively addresses urgent hunger.",
  confidence:0.7,evidenceIds:[12112,12113]}]},events,[]);
 assert.equal(saved.statement,"Picked red from tree_003 (inventory capacity 9).");
});
