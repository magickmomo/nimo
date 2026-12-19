import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {applyBoundedGoal,parseContract,boundedGoalSchema}=await importTypeScript(new URL("../src/decision/bounded-goal.ts",import.meta.url));
const {WORLD_OBJECTS}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const {tick}=await loadWorldWorker();

test("only new committed milestones in order reset the stall counter",()=>{
  const before="Finish and hang a sketch",contract={outcomes:["finish_sketch","hang_art"],stopAfter:3,at:null};
  const run=(prior,event,id=42)=>applyBoundedGoal({before,proposed:before,abandon:false,contract,prior,tick:9,
    receipt:event?{event,id,position:{x:1,y:1}}:undefined});
  const one=run(null,"TRAVEL_OK");
  const two=run(one.active,"SKETCH_FINISHED");
  assert.equal(two.active.withoutProgress,0);
  assert.equal(run(two.active,"GALLERY_ARTWORK_HUNG",42).goal,before);
  assert.deepEqual(run(two.active,"GALLERY_ARTWORK_HUNG",43).resolution.evidence,[42,43]);
});
test("goal paraphrases and note edits cannot reset its allowance",()=>{
  const before="Take one pause",contract={outcomes:["rest"],stopAfter:3,at:{x:4,y:5}};
  let prior={goal:before,contract,evidence:[],withoutProgress:0};
  for(let tick=1;tick<=3;tick++){
    const r=applyBoundedGoal({before,proposed:"Take a quiet break",contract:{...contract,stopAfter:10},abandon:false,prior,tick,
      receipt:{event:"PROJECT_NOTES_EDITED",id:tick,position:{x:4,y:5}}});
    if(tick<3){assert.equal(r.goal,before);prior=r.active;}
    else{assert.equal(r.goal,null);assert.equal(r.resolution.status,"stalled");assert.deepEqual(r.resolution.evidence,[]);}
  }
});
test("rest at the wrong tile and failed terminal saves cannot complete a goal",()=>{
  for(const [expected,event] of [["rest","RESTED"],["code_draft","TERMINAL_DRAFT_FAILED"]]){
    const r=applyBoundedGoal({before:null,proposed:"A finite goal",abandon:false,
      contract:{outcomes:[expected],stopAfter:3,at:{x:4,y:5}},tick:1,
      receipt:{event,id:1,position:{x:3,y:5}}});
    assert.equal(r.goal,"A finite goal");
    assert.equal(r.active.evidence.length,0);
  }
});
function fixture(t, enabled=true){
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  sqlite.exec("UPDATE world_settings SET hunger_rate=0");
  const env={DB,OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:"offline",BOUNDED_GOALS:enabled?"true":"false",ACTION_SEQUENCES:"true",
    INTEGRATED_ACTION_QUEUE:"true",INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",COMPACT_CONTEXT:"true"};
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  const mock=fn=>t.mock.method(globalThis,"fetch",async(_url,req)=>{
    const p=JSON.parse(req.body),args=fn(p);
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}]});
  });
  const run=async()=>assert.equal((await tick(env,true)).status,"ok",sqlite.prepare("SELECT content FROM events WHERE action='ERROR' ORDER BY id DESC LIMIT 1").get()?.content);
  return {env,sqlite,state,mock,run};
}
const set=(goal,doneWhen)=>({now:{action:"update_intention",operation:"set",goal,reason:"A short, finite goal.",evidenceEventIds:[]},next:[],doneWhen});
test("real tick: 8:27-style travel cannot finish a rest goal; committed rest closes it",async t=>{
  const {sqlite,state,mock,run}=fixture(t);
  const nook=WORLD_OBJECTS.find(o=>o.id==="garden_nook_001");
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(nook.x,nook.y+2);
  const aim="Pause quietly at the garden nook";
  let calls=0;
  mock(p=>{
    assert.ok(p.tools[0].parameters.properties.doneWhen);
    if(++calls===1)return set(aim,{outcomes:["rest"],stopAfter:4,at:null});
    if(calls===2){
      const c=JSON.parse(p.input.split("\n\n")[1]);
      assert.equal(c.currentIntention,aim);
      assert.deepEqual(c.goalLimit.remaining,["rest"]);
      return {now:{action:"travel_to",x:nook.x+1,y:nook.y+2,goal:aim,intentDisposition:"complete"},next:[],doneWhen:null};
    }
    return {now:{action:"rest",goal:aim,intentDisposition:"keep"},next:[],doneWhen:null};
  });
  await run();assert.equal(state().currentGoal,aim);
  await run();assert.equal(state().currentGoal,aim);
  assert.ok(sqlite.prepare("SELECT id FROM events WHERE action='TRAVEL_OK'").get());
  await run();assert.equal(calls,3);
  assert.equal(state().currentGoal,null);
  const rest=sqlite.prepare("SELECT id FROM events WHERE action='RESTED'").get();
  assert.deepEqual(state().lastBoundedGoal.evidence,[rest.id]);
  assert.equal(state().lastBoundedGoal.status,"completed");
});
test("real tick: a paused project's changing notes end in a stall, not closure",async t=>{
  const {sqlite,state,mock,run}=fixture(t);
  sqlite.exec("INSERT INTO nimo_projects(id,title,objective,next_step,status) VALUES(2,'Study','Practice','Wait','paused')");
  const aim="Finish hanging art";
  let calls=0;
  mock(()=>{
    if(++calls===1)return set(aim,{outcomes:["hang_art"],stopAfter:3,at:null});
    if(calls===5)return set("Take a short rest",{outcomes:["rest"],stopAfter:3,at:null});
    return {now:{action:"update_project",projectId:2,nextStep:"Wait",goal:aim,progressNote:"Note "+calls,status:"paused",intentDisposition:"keep"},next:[],doneWhen:null};
  });
  await run();
  await run();assert.equal(state().currentGoal,aim);
  await run();assert.equal(state().currentGoal,aim);
  await run();assert.equal(state().currentGoal,null);
  assert.equal(state().lastBoundedGoal.status,"stalled");
  assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='PROJECT_NOTES_EDITED'").get().n,3);
  await run();assert.equal(state().currentGoal,"Take a short rest");assert.equal(calls,5);
});
test("off switch leaves an unbounded goal and original schema intact",async t=>{
  const {state,mock,run}=fixture(t,false);
  mock(p=>{assert.equal(p.tools[0].parameters.properties.doneWhen,undefined);return set("An old-style goal",null);});
  await run();assert.equal(state().currentGoal,"An old-style goal");assert.equal(state().boundedGoal,undefined);
});

const {TERMINAL}=await importTypeScript(new URL("../../shared/world-model/terminal.ts",import.meta.url));
for(const confirmed of [true,false])test("real tick: only a confirmed Terminal save closes the coding goal ("+confirmed+")",async t=>{
  const {env,sqlite,state,mock,run}=fixture(t);
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y+1);
  let saves=0,calls=0;
  env.TERMINAL_ENABLED="true";
  env.WORKSHOP_WRITER={fetch:async()=>{saves++;return Response.json({status:confirmed?"saved":"failed"});}};
  const goal="Save a private garden clock draft";
  mock(()=>{
    if(++calls===1)return set(goal,{outcomes:["code_draft"],stopAfter:4,at:{x:TERMINAL.x+1,y:TERMINAL.y+1}});
    return {now:{action:"write_code_draft",slug:"garden-clock",indexHtml:"<h1>Garden clock</h1>",
      readme:"A garden clock",stylesheet:null,script:null,goal,intentDisposition:"keep"},next:[],doneWhen:null};
  });
  await run();await run();
  assert.equal(calls,2);assert.equal(saves,1);
  assert.equal(state().currentGoal,confirmed?null:goal);
  assert.equal(state().lastBoundedGoal?.status,confirmed?"completed":undefined);
});


test("fruit goal only accepts the committed matching fruit, including queued turns",()=>{
  const before="Collect amber fruit",contract={outcomes:["pick_fruit"],targets:["amber"],stopAfter:3,at:null};
  const run=(prior,targets,id)=>applyBoundedGoal({before,proposed:before,abandon:false,contract,prior,tick:id,
    receipt:{event:"PICK_OK",id,position:{x:1,y:1},targets}});
  const wrong=run(null,["red","tree_003"],1);
  assert.equal(wrong.goal,before);assert.deepEqual(wrong.active.evidence,[]);
  const missing=run(wrong.active,[],2);assert.equal(missing.active.withoutProgress,1);
  const right=run(missing.active,["amber","tree_004"],3);
  assert.equal(right.resolution.status,"completed");assert.deepEqual(right.resolution.evidence,[3]);
});
test("targets attach to individual milestones, not just the final one",()=>{
  const before="Water one plot and hang a specific sketch",contract={outcomes:["water_plot","hang_art"],targets:["plot_001","5"],stopAfter:3,at:null};
  const run=(prior,event,targets,id)=>applyBoundedGoal({before,proposed:before,abandon:false,contract,prior,tick:id,
    receipt:{event,id,position:{x:1,y:1},targets}});
  const wrong=run(null,"WATER_PLOT_OK",["plot_002"],1);
  assert.deepEqual(wrong.active.evidence,[]);
  const watered=run(wrong.active,"WATER_PLOT_OK",["plot_001"],2);
  assert.deepEqual(watered.active.evidence,[2]);
  const wrongArt=run(watered.active,"GALLERY_ARTWORK_HUNG",["6"],3);
  assert.deepEqual(wrongArt.active.evidence,[2]);
  assert.deepEqual(run(wrongArt.active,"GALLERY_ARTWORK_HUNG",["5"],4).resolution.evidence,[2,4]);
});
test("legacy fruit contracts cannot falsely close; rebind retains the deadline",()=>{
  const before="Collect amber fruit",contract={outcomes:["pick_fruit"],stopAfter:3,at:null};
  const prior={goal:before,contract,evidence:[],withoutProgress:1};
  const wrong=applyBoundedGoal({before,proposed:before,abandon:false,prior,tick:1,
    receipt:{event:"PICK_OK",id:1,position:{x:1,y:1},targets:["red"]}});
  assert.equal(wrong.active.withoutProgress,2);
  const rebound=applyBoundedGoal({before,proposed:before,abandon:false,prior:wrong.active,tick:2,
    contract:{...contract,targets:["amber"],stopAfter:10}});
  assert.equal(rebound.resolution.status,"stalled");
});
test("target schema and parser validate count; explicit null permits generic collecting",()=>{
  const base={outcomes:["pick_fruit"],stopAfter:4,at:null};
  assert.ok(boundedGoalSchema().anyOf[1].required.includes("targets"));
  assert.equal(parseContract({...base,targets:[]}),undefined);
  assert.equal(parseContract({...base,targets:[""]}),undefined);
  assert.equal(parseContract({...base,targets:["amber","red"]}),undefined);
  const contract=parseContract({...base,targets:[null]});
  const result=applyBoundedGoal({before:null,proposed:"Pick any fruit",abandon:false,contract,tick:1,
    receipt:{event:"PICK_OK",id:1,position:{x:1,y:1},targets:["red"]}});
  assert.equal(result.resolution.status,"completed");
});
test("real tick: wrong fruit does not finish amber collection",async t=>{
  const {sqlite,state,mock,run}=fixture(t);
  const tree=WORLD_OBJECTS.find(o=>o.id==="tree_003");
  const amber=WORLD_OBJECTS.find(o=>o.id==="tree_004");
  sqlite.exec("UPDATE world_food_trees SET last_seen_stock=stock,seen_fruit=fruit WHERE id IN (\'tree_003\',\'tree_004\')");
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(tree.x,tree.y+1);
  const goal="Collect amber fruit";
  let calls=0;
  mock(()=>++calls===1?set(goal,{outcomes:["pick_fruit"],targets:["amber"],stopAfter:4,at:null}):
    {now:{action:"pick_fruit",treeId:calls===2?tree.id:amber.id,goal,intentDisposition:"complete"},next:[],doneWhen:null});
  await run();await run();
  assert.ok(sqlite.prepare("SELECT id FROM events WHERE action='PICK_OK' AND content LIKE '%red%'").get());
  assert.equal(state().currentGoal,goal);
  assert.deepEqual(state().boundedGoal.evidence,[]);
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(amber.x,amber.y+1);
  await run();
  const picked=sqlite.prepare("SELECT id FROM events WHERE action=\'PICK_OK\' AND content LIKE \'%amber%\'").get();
  assert.ok(picked);assert.equal(state().currentGoal,null);
  assert.deepEqual(state().lastBoundedGoal.evidence,[picked.id]);
});

for(const scenario of [
  {label:"flower item",target:"wildflower",matches:true},
  {label:"actual source patch",target:"wildflowers_10_10",matches:true},
  {label:"a different patch",target:"wildflowers_10_11",matches:false},
  {label:"a seed actually found",target:"flower_seed",seed:true,matches:true},
  {label:"a seed not found",target:"flower_seed",matches:false},
  {label:"full bag",target:"wildflower",full:true,matches:false},
])test("real tick: flower goal checks "+scenario.label,async t=>{
  const {sqlite,state,mock,run}=fixture(t);
  const patch="wildflowers_10_10";
  sqlite.prepare("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES(?,9,9,3,0)").run(patch);
  sqlite.exec("UPDATE world_position SET x=9,y=9");
  if(scenario.full)for(let i=0;i<9;i++)sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
  t.mock.method(Math,"random",()=>scenario.seed?0.01:0.5);
  const goal="Collect a nearby wildflower while making use of the available patch.";
  let calls=0;
  mock(()=>++calls===1?set(goal,{outcomes:["pick_flowers"],targets:[scenario.target],stopAfter:3,at:null}):
    {now:{action:"pick_flowers",patchId:patch,goal,intentDisposition:"complete"},next:[],doneWhen:null});
  await run();await run();
  assert.equal(calls,2);
  const pick=sqlite.prepare("SELECT id FROM events WHERE action='FLOWERS_PICKED'").get();
  assert.equal(Boolean(pick),!scenario.full);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM wildflower_inventory WHERE kind='flower_seed'").get().n,scenario.seed?1:0);
  assert.equal(state().currentGoal,scenario.matches?null:goal);
  if(scenario.matches)assert.deepEqual(state().lastBoundedGoal.evidence,[pick.id]);
  else assert.deepEqual(state().boundedGoal.evidence,[]);
});

test("real tick: a pick can complete an old flower goal when it supplies the missing criterion",async t=>{
  const {sqlite,state,mock,run}=fixture(t);
  const goal="Pick a wildflower",patch="wildflowers_10_10";
  sqlite.prepare("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES(?,9,9,3,0)").run(patch);
  sqlite.prepare("UPDATE world_position SET x=9,y=9").run();
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?)").run(goal);
  t.mock.method(Math,"random",()=>0.5);
  let calls=0;
  mock(()=>({now:{action:"pick_flowers",patchId:patch,goal,intentDisposition:"complete"},next:[],
    doneWhen:++calls===1?null:{outcomes:["pick_flowers"],targets:["wildflower"],stopAfter:3,at:null}}));
  await run();
  assert.equal(state().currentGoal,goal,"Bare completion is not verified");
  assert.equal(state().lastBoundedGoal,undefined);
  await run();
  assert.equal(state().currentGoal,null);
  const pick=sqlite.prepare("SELECT id FROM events WHERE action='FLOWERS_PICKED' ORDER BY id DESC LIMIT 1").get();
  assert.deepEqual(state().lastBoundedGoal.evidence,[pick.id]);
});

for(const [queued,cached] of [[false,false],[true,false],[true,true]])test(
 "real tick: critical hunger credits a committed flower pick (queued="+queued+", cached="+cached+")",async t=>{
  const {env,sqlite,state,mock,run}=fixture(t);
  if(cached)Object.assign(env,{WORLD_PROMPT_CACHE_PILOT:"true",LEAN_WORLD_PROMPT:"true",LEAN_DECISION_CONTEXT:"true"});
  const goal="Gather wildflowers to make a small arrangement.",patch="wildflowers_10_10";
  const contract={outcomes:["pick_flowers"],targets:[null],stopAfter:5,at:null};
  sqlite.prepare("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES(?,9,9,3,0)").run(patch);
  sqlite.exec("UPDATE world_position SET x=9,y=9");
  for(let i=0;i<8;i++)sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.hunger',1,'$.currentGoal',?,'$.boundedGoal',json(?))")
    .run(goal,JSON.stringify({goal,contract,evidence:[],withoutProgress:2}));
  t.mock.method(Math,"random",()=>0.5);
  const pick={action:"pick_flowers",patchId:patch};
  let calls=0, firstRequest;
  mock(p=>{
    const context=JSON.parse(cached?p.input.at(-1).content:p.input.split("\n\n")[1]);
    assert.equal(context.needsPercent.fullness,0);
    if(++calls===1){
      firstRequest=p;
      assert.equal(context.flowerPickingBlocked,undefined);
      return {now:{...pick,goal,intentDisposition:"keep"},next:[],doneWhen:null};
    }
    if(calls===2){
      assert.equal(context.flowerPickingBlocked,"Needs two free bag slots.");
      assert.ok(!(context.availability?.availableHere??context.availableActions).includes("pick_flowers"));
      if(cached){
        assert.deepEqual(p.input[0],firstRequest.input[0],"the cacheable prefix is unchanged");
        assert.deepEqual(p.tools,firstRequest.tools,"the full cached tool schema is unchanged");
        assert.ok(!context.availability.localTargets.some(action=>action.name==="pick_flowers"));
      }
      return {now:{action:"discard_wildflower",kind:"wildflower",goal,intentDisposition:"keep"},
        next:queued?[{action:"pick_flowers",target:patch,seed:null}]:[],doneWhen:null};
    }
    if(calls===3&&!queued)return {now:{...pick,goal,intentDisposition:"keep"},next:[],doneWhen:null};
    assert.equal(context.goalLimit,null,"the next decision no longer sees the completed flower contract");
    assert.equal(context.currentIntention,null);
    return {now:{action:"remember",text:"Ready to choose a new activity.",intentDisposition:"keep"},next:[],doneWhen:null};
  });
  await run();
  assert.ok(sqlite.prepare("SELECT id FROM events WHERE action='WRITE_ERROR'").get());
  assert.deepEqual(state().boundedGoal.evidence,[]);
  assert.equal(state().boundedGoal.withoutProgress,2);
  await run();
  assert.equal(state().boundedGoal.withoutProgress,2);
  assert.equal(Boolean(state().actionSequence),queued);
  await run();
  assert.equal(calls,queued?2:3);
  const receipt=sqlite.prepare("SELECT id FROM events WHERE action='FLOWERS_PICKED'").get();
  assert.ok(receipt,"a flower actually entered the bag");
  assert.equal(state().currentGoal,null);
  assert.equal(state().boundedGoal,null);
  assert.equal(state().lastBoundedGoal.status,"completed");
  assert.deepEqual(state().lastBoundedGoal.evidence,[receipt.id]);
  await run();
});

const drawingMarks=[{points:[[10,10],[30,30]],color:"#aa88cc",width:2,media:"pencil",shape:"line"}];
const drawingTitle="Three Petals in the Pause";
for(const scenario of [
  {target:drawingTitle,status:"finished",matches:true},
  {target:"2",status:"finished",matches:true},
  {target:"1",status:"finished",matches:false},
  {target:"Different title",status:"finished",matches:false},
  {target:drawingTitle,status:"abandoned",matches:false},
  {target:drawingTitle,status:"finished",blank:true,matches:false},
])test("real tick: finish sketch goal verifies "+JSON.stringify(scenario),async t=>{
  const {sqlite,state,mock,run}=fixture(t);
  sqlite.exec("INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture')");
  const add=sqlite.prepare("INSERT INTO nimo_sketches(title,intention,status,strokes_json,stroke_count) VALUES(?,?,?,?,?)");
  add.run(drawingTitle,"Older study","finished",JSON.stringify(drawingMarks),1);
  add.run(drawingTitle,"New study","drawing",JSON.stringify(scenario.blank?[]:drawingMarks),scenario.blank?0:1);
  const goal="Complete the new flower drawing";
  let calls=0;
  mock(()=>++calls===1?set(goal,{outcomes:["finish_sketch"],targets:[scenario.target],stopAfter:4,at:null}):
    {now:{action:"finish_sketch",sketchId:2,status:scenario.status,goal,intentDisposition:"complete"},next:[],doneWhen:null});
  await run();await run();
  assert.equal(state().currentGoal,scenario.matches?null:goal);
  const saved=sqlite.prepare("SELECT status FROM nimo_sketches WHERE id=2").get();
  assert.equal(saved.status,scenario.blank?"drawing":scenario.status);
  if(scenario.matches){
    const receipt=sqlite.prepare("SELECT id FROM events WHERE action='SKETCH_FINISHED'").get();
    assert.deepEqual(state().lastBoundedGoal.evidence,[receipt.id]);
    assert.equal(state().lastBoundedGoal.status,"completed");
  }else assert.deepEqual(state().boundedGoal.evidence,[]);
});

test("real tick: start, draw, finish the newly created drawing using its title",async t=>{
  const {sqlite,state,mock,run}=fixture(t);
  sqlite.exec("INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture')");
  const goal="Create a new flower study";
  const doneWhen={outcomes:["start_sketch","draw","finish_sketch"],targets:[drawingTitle,drawingTitle,drawingTitle],stopAfter:5,at:null};
  let calls=0;
  mock(()=>{
    if(++calls===1)return {now:{action:"start_sketch",title:drawingTitle,intention:"Study petals",paper:null,goal,intentDisposition:"keep"},next:[],doneWhen};
    if(calls===2)return {now:{action:"draw_strokes",sketchId:1,strokes:drawingMarks,goal,intentDisposition:"keep"},next:[],doneWhen:null};
    return {now:{action:"finish_sketch",sketchId:1,status:"finished",goal,intentDisposition:"complete"},next:[],doneWhen:null};
  });
  await run();
  assert.deepEqual(state().boundedGoal.contract.targets,[drawingTitle,"1","1"]);
  await run();assert.equal(state().boundedGoal.evidence.length,2);
  await run();assert.equal(state().currentGoal,null);
  assert.deepEqual(state().lastBoundedGoal.evidence,sqlite.prepare("SELECT id FROM events WHERE action IN ('SKETCH_STARTED','SKETCH_DRAWN','SKETCH_FINISHED') ORDER BY id").all().map(row=>row.id));
});

test("a same-title different ID cannot finish the bound drawing's milestones",()=>{
  const goal="Finish and hang the new sketch";
  const contract={outcomes:["start_sketch","finish_sketch","hang_art"],targets:[drawingTitle,drawingTitle,drawingTitle],stopAfter:4,at:null};
  const position={x:1,y:1};
  const run=(prior,event,id,sketchId)=>applyBoundedGoal({before:prior?goal:null,proposed:goal,abandon:false,
    contract:prior?undefined:contract,prior,tick:id,
    receipt:{event,id,position,targets:[String(sketchId),drawingTitle],sketch:{id:sketchId,title:drawingTitle}}});
  const start=run(null,"SKETCH_STARTED",10,334);
  assert.deepEqual(start.active.contract.targets,[drawingTitle,"334","334"]);
  const wrong=run(start.active,"SKETCH_FINISHED",11,335);
  assert.deepEqual(wrong.active.evidence,[10]);
  const finished=run(wrong.active,"SKETCH_FINISHED",12,334);
  assert.deepEqual(finished.active.evidence,[10,12]);
  const wrongHang=run(finished.active,"GALLERY_ARTWORK_HUNG",13,335);
  assert.deepEqual(wrongHang.active.evidence,[10,12]);
  assert.deepEqual(run(wrongHang.active,"GALLERY_ARTWORK_HUNG",14,334).resolution.evidence,[10,12,14]);
});

test("real tick: Terminal dry-run offers save then test, and logs intent without using a supplied loader",async t=>{
  const {env,sqlite,mock,run}=fixture(t);
  const {TERMINAL}=await importTypeScript(new URL("../../shared/world-model/terminal.ts",import.meta.url));
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y-1);
  env.CREATED_TOOLS_DRY_RUN="true";
  env.CREATED_TOOLS_ENABLED="true";
  let loaderCalls=0;
  env.UTILITY_LOADER={load(){loaderCalls++;throw Error("no execution permitted")}};
  let calls=0;
  mock(p=>{
    const schema=JSON.stringify(p.tools);
    assert.match(schema,/"manage_tool"/);
    assert.doesNotMatch(schema,/"run_tool"|"register"|"unregister"/);
    const save=++calls===1;
    assert.equal(schema.includes('"test"'),!save);
    return {now:{action:"manage_tool",operation:save?"save":"test",toolId:"bed-check",description:save?"Check beds":null,
      source:save?'export default () => "private fixture"':null,goal:null,intentDisposition:"keep"},next:[],doneWhen:null};
  });
  await run();await run();
  assert.equal(calls,2);
  const receipt=sqlite.prepare("SELECT content FROM events WHERE action='CREATED_TOOL_TEST_REQUESTED'").get();
  assert.match(receipt?.content??"",/bed-check \(revision 1\).*nothing ran or passed/);
  assert.doesNotMatch(receipt.content,/private fixture/);
  assert.equal(loaderCalls,0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM created_tool_daily").get().n,0);
  assert.equal(sqlite.prepare("SELECT tested+registered approvals FROM created_tools").get().approvals,0);
});

test("evidence-led goal choice cites an observed outcome, persists the reason and keeps executing",async t=>{
  const {env,sqlite,state,mock,run}=fixture(t);
  env.EXPERIMENT_GOAL_ORIGIN="true";
  const patch="wildflowers_10_10";
  sqlite.prepare("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES(?,9,9,3,0)").run(patch);
  sqlite.exec("UPDATE world_position SET x=9,y=9");
  const {lastInsertRowid}=sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('tool','SKETCH_FINISHED','Finished drawing #42')").run();
  const goal="Pick a flower to compare against the finished sketch";
  const why="See what I missed in the drawing.";
  const ref={eventId:Number(lastInsertRowid),why};
  let count=0;
  mock(p=>{
    const context=JSON.parse(p.input.split("\n\n")[1]);
    assert.ok(p.tools[0].parameters.required.includes("goalOrigin"));
    switch(++count){
      case 1:
        assert.deepEqual(context.goalOpportunities,[{eventId:ref.eventId,observation:"Finished drawing #42."}]);
        return {...set(goal,{outcomes:["pick_flowers"],targets:[patch],stopAfter:4,at:null}),goalOrigin:ref};
      case 2:
        assert.equal(context.goalOpportunities,undefined);
        assert.deepEqual(context.currentGoalOrigin,ref);
        return {now:{action:"pick_flowers",patchId:patch,goal,intentDisposition:"keep"},next:[],doneWhen:null,goalOrigin:null};
      default:
        assert.equal(context.currentGoalOrigin,undefined);
        assert.equal(context.goalOpportunities,undefined,"critical hunger gets no new goal-choice prompt");
        return {now:{action:"remember",text:"Look for food",intentDisposition:"keep"},next:[],doneWhen:null,goalOrigin:null};
    }
  });
  await run();
  assert.deepEqual(state().goalOrigin,{...ref,goal});
  await run();
  assert.equal(state().goalOrigin,undefined);
  assert.equal(state().lastBoundedGoal.status,"completed");
  sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',1)");
  await run();
});

test("goal origin accepts only observed IDs and a short reason",async ()=>{
  const {validateGoalOrigin}=await importTypeScript(new URL("../src/decision/goal-origin.ts",import.meta.url));
  assert.equal(validateGoalOrigin({eventId:2,why:"Invented"},[{eventId:1}]),undefined);
  assert.equal(validateGoalOrigin({eventId:1,why:" "},[{eventId:1}]),undefined);
  assert.equal(validateGoalOrigin({eventId:1,why:"x".repeat(181)},[{eventId:1}]),undefined);
  assert.deepEqual(validateGoalOrigin({eventId:1,why:" Compare shapes. "},[{eventId:1}]),{eventId:1,why:"Compare shapes."});
});

test("interest returns only on fresh specified evidence and continues through a verified goal",async t=>{
  const {env,sqlite,state,mock,run}=fixture(t);
  Object.assign(env,{EXPERIMENT_GOAL_ORIGIN:"true",EXPERIMENT_INTEREST_THREAD:"true"});
  sqlite.exec("UPDATE world_position SET x=9,y=9; INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES('wildflowers_10_10',9,9,3,0)");
  const insert=sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('tool',?,?)");
  const source=Number(insert.run("SKETCH_FINISHED","Finished drawing #42").lastInsertRowid);
  const why="How does a real bloom compare to my drawing?";
  const neutral={now:{action:"remember",text:"Look around",intentDisposition:"keep"},next:[],doneWhen:null,goalOrigin:null,interestThread:null};
  const goal="Bring one bloom to compare against my drawing";
  let call=0,opening;
  mock(p=>{
    const c=JSON.parse(p.input.split("\n\n")[1]);
    assert.ok(p.tools[0].parameters.required.includes("interestThread"));
    switch(++call){
      case 1:
        assert.deepEqual(c.interestChoice.operations,["save"]);
        return {...neutral,interestThread:{operation:"save",sourceEventId:source,topic:"Drawing from life",question:why,revisitOn:"SKETCH_FINISHED"}};
      case 2:
      case 3:
        assert.equal(c.interestChoice,undefined);
        return neutral;
      case 4:
        assert.equal(c.interestChoice.opening.eventId,opening);
        return {...set(goal,{outcomes:["pick_flowers"],targets:["wildflowers_10_10"],stopAfter:4,at:null}),goalOrigin:null,
          interestThread:{operation:"resume",sourceEventId:opening,topic:null,question:null,revisitOn:null}};
      case 5:
        assert.equal(c.interestChoice,undefined);
        return {...neutral,now:{action:"pick_flowers",patchId:"wildflowers_10_10",goal,intentDisposition:"keep"}};
      default:
        assert.equal(c.interestChoice,undefined);
        return neutral;
    }
  });
  await run();
  assert.equal(state().interestThread.question,why);
  insert.run("FLOWERS_PICKED","Gathered one wildflower.");
  await run();
  await run();
  opening=Number(insert.run("SKETCH_FINISHED","Finished drawing #43").lastInsertRowid);
  await run();
  assert.equal(state().lastInterestTransition.kind,"resumed");
  await run();
  assert.equal(state().lastInterestTransition.kind,"completed");
  assert.equal(state().interestThread.linkedGoal,undefined);
  await run();
});

test("a declined opening is consumed and a stalled linked goal parks the interest",async ()=>{
  const {interestOpportunity,interestEdit,settleInterest}=await importTypeScript(new URL("../src/decision/interest-thread.ts",import.meta.url));
  const thread={topic:"Drawing",question:"Compare leaves?",revisitOn:"SKETCH_FINISHED",sourceEventId:1,cursor:1,updatedTick:1};
  const event={id:3,kind:"tool",action:"SKETCH_FINISHED",content:"Finished drawing #2"};
  const opening=interestOpportunity(thread,[event],4);
  assert.ok(opening);
  const declined=settleInterest(thread,interestEdit(null,thread,opening,[],3,false),5,null,false,undefined,3);
  assert.equal(interestOpportunity(declined.thread,[event],6),undefined);
  const stalled=settleInterest({...thread,linkedGoal:"Compare leaves"},undefined,5,null,false,{goal:"Compare leaves",status:"stalled"},3);
  assert.equal(stalled.outcome,"stalled");
  assert.equal(stalled.thread.parked,true);
});
