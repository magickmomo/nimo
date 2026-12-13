import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {backup,DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker,sqliteAdapter} from "../scripts/isolated-world.mjs";

const {tick,advanceJourney,LIVE_GARDEN_RULES}=await loadWorldWorker();

function fixture(t,goal){
 const {sqlite,DB}=isolatedWorld();
 let next,payload;
 t.mock.method(globalThis,"fetch",async(url,init)=>{
  assert.equal(String(url),"https://api.openai.com/v1/responses");
  assert.equal(payload,null,"Only one decision request per step");
  payload=JSON.parse(init.body);
  return Response.json({output:[{type:"function_call",name:next.name,arguments:JSON.stringify(next.name==="think"
    ?{text:"Offline validation",intentDisposition:"keep"}
    :{...next.args,goal,intentDisposition:"keep"})}]});
 });
 sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?)").run(goal);
 sqlite.prepare(`INSERT INTO consolidated_memories_v2(subject,statement,category,confidence,status,memory_kind)
   VALUES(?,?,'experience',0.9,'established','semantic')`).run(goal,
   "On earlier walks the garden beds and the path toward the shop looked different in the changing light. Those walks were useful for noticing the arrangement. That observation does not say how much food, money or inventory space is currently available.");
 const step=async(db,name,args={},recall=true,settings={})=>{
  payload=null;next={name,args};
  const result=await tick({DB:db,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",
    ACTION_OUTCOME_MEMORY:recall?"true":"control",...settings},true);
  assert.ok(payload,"Model payload must be captured");
  return {result,context:JSON.parse(payload.input.split("\n\n",3)[1]),payload};
 };
 const restart=async()=>{
  const dir=mkdtempSync(join(tmpdir(),"nimo-outcome-lifecycle-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  // Clone the actual DB after the actions, without copying any in-memory cache.
  const pair=[];
  for(const name of ["recall","control"]){
   const target=join(dir,name+".sqlite");
   await backup(sqlite,target);
   const reopened=new DatabaseSync(target);
   t.after(()=>reopened.close());
   pair.push(sqliteAdapter(reopened));
  }
  return pair;
 };
 t.after(()=>sqlite.close());
 return {sqlite,DB,step,restart};
}

function checkedEvidence(db,key,expectedAction){
 const record=db.prepare(`SELECT a.event_id,a.observations,ep.outcome_json
  FROM action_outcomes a JOIN episodic_memory ep ON ep.event_id=a.event_id
  JOIN events e ON e.id=a.event_id WHERE a.lookup_key=? AND e.action=?`).get(JSON.stringify(key),expectedAction);
 assert.ok(record,"Projection must link to a real journal outcome and episode");
 assert.equal(record.observations,1);
 return JSON.parse(record.outcome_json).actionOutcome;
}

function compareRecall(treatment,control,expected){
 assert.deepEqual(treatment.context.observedActionHistory,expected);
 assert.equal(control.context.observedActionHistory,undefined);
 assert.equal(treatment.context.currentBlockers,undefined);
 assert.equal(control.context.currentBlockers,undefined);
 assert.deepEqual(treatment.payload.tools,control.payload.tools);
 assert.deepEqual(treatment.context.availableActions,control.context.availableActions);
 assert.deepEqual(treatment.context.recentMemories,control.context.recentMemories);
}

test("actual meals survive intervening actions and reopened storage without seeded outcome rows",async t=>{
 const {sqlite,DB,step,restart}=fixture(t,"Improve fullness");
 sqlite.exec(`UPDATE world SET state=json_set(state,'$.emotions.hunger',0.78);
  INSERT INTO world_food_inventory(fruit) VALUES ('red'),('red'),('amber'),('amber');`);
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM action_outcomes").get().n,0);
 const red=await step(DB,"eat_fruit",{fruit:"red"});
 assert.equal(red.context.observedActionHistory,undefined);
 assert.match(red.result.toolOutcome,/-18 percentage points/);
 const amber=await step(DB,"eat_fruit",{fruit:"amber"});
 assert.match(amber.result.toolOutcome,/\+35 percentage points/);
 assert.equal(checkedEvidence(sqlite,["eat_fruit","red",""],"EAT_OK").changes[0].delta,-18);
 assert.equal(checkedEvidence(sqlite,["eat_fruit","amber",""],"EAT_OK").changes[0].delta,35);
 for(const path of ["first.txt","second.txt"]){
  const turn=await step(DB,"write_document",{path,content:"Unrelated notes about the garden path."});
  assert.match(turn.result.toolOutcome,/WRITE OK/);
 }
 const [withRecall,withoutRecall]=await restart();
 const treatment=await step(withRecall,"think"),control=await step(withoutRecall,"think",{},false);
 assert.ok(treatment.context.recentExperiences.length);
 assert.ok(treatment.context.recentExperiences.every(e=>e.action!=="EAT_OK"));
 compareRecall(treatment,control,["eat_fruit(amber): fullness +35 (n=1)","eat_fruit(red): fullness -18 (n=1)"]);
});

test("a real blocked harvest and settled sale return as evidence at another ripe plot",async t=>{
 const {sqlite,DB,step,restart}=fixture(t,"Harvest the carrots");
 sqlite.exec(`UPDATE world_position SET x=9,y=10;
  UPDATE garden_plots SET planted_at=1,watered_at=2,crop='carrot' WHERE id IN ('plot_001','plot_003');
  INSERT INTO wildflower_inventory(kind) VALUES ('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower');`);
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM action_outcomes").get().n,0);
 const failed=await step(DB,"harvest_crop",{plotId:"plot_001"});
 assert.match(failed.result.toolOutcome,/Bag already full/);
 assert.deepEqual(checkedEvidence(sqlite,["harvest_crop","carrot","bag_full"],"WRITE_ERROR"),
  {action:"harvest_crop",target:"carrot",location:"plot_001",result:"blocked",condition:"bag_full",missing:1});
 assert.match((await step(DB,"travel_to_object",{objectId:"store_001"})).result.toolOutcome,/beside store_001/);
 assert.match((await step(DB,"sell_item",{item:"wildflower"})).result.toolOutcome,/nothing sold yet/i);
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM action_outcomes").get().n,1);
 assert.match((await step(DB,"confirm_sale",{quantity:1})).result.toolOutcome,/freed 1 bag slot/);
 assert.equal(checkedEvidence(sqlite,["sell_item","wildflower",""],"SELL_ITEM_OK").changes.find(x=>x.metric==="bagSlotsFree").delta,1);
 async function walk(x,y){
  await step(DB,"travel_to",{x,y});
  const a=await advanceJourney(DB,new Date(Date.now()+120000),true);
  assert.ok(a.status==="completed"||a.status==="idle");
 }
 await walk(10,11);
 const succeeds=await step(DB,"harvest_crop",{plotId:"plot_001"});
 assert.match(succeeds.result.toolOutcome,/HARVEST_CROP OK/);
 assert.equal(succeeds.context.observedActionHistory,undefined,"Old blocker does not apply while the bag has space");
 await walk(10,12);
 const [withRecall,withoutRecall]=await restart();
 const treatment=await step(withRecall,"think"),control=await step(withoutRecall,"think",{},false);
 assert.equal(treatment.context.garden.inventoryUsed,9);
 assert.ok(treatment.context.recentExperiences.every(e=>!["WRITE_ERROR","SELL_ITEM_OK"].includes(e.action)));
 compareRecall(treatment,control,[
  "harvest_crop(carrot) (last at plot_001): bagSlotsFree -1 (n=1), items +1 (n=1), last plotStage ready→empty",
  "harvest_crop(carrot) failed with bag_full (n=1)",
  "sell_item(wildflower) (last at store_001): bagSlotsFree +1 (n=1), coins +1 (n=1), items -1 (n=1)",
 ]);
});

// Only this test process's in-memory Worker sees the alternative physics.
// The final response is scripted. The experiment measures the inputs to choice.
for(const [world,red,amber] of [
 ["normal",-18,35],["reversed",35,-18],["equal",20,20],["unknown",null,null],
]){
 test("paired meal evidence with no ordinary memories: "+world,async t=>{
  const {sqlite,DB,step,restart}=fixture(t,"Improve fullness");
  const rules=LIVE_GARDEN_RULES.fruit.hungerDelta;
  const original={...rules};
  t.after(()=>Object.assign(rules,original));
  sqlite.exec(`DELETE FROM consolidated_memories_v2;
    UPDATE world_settings SET hunger_rate=0;
    UPDATE world SET state=json_set(state,'$.emotions.hunger',0.6);
    INSERT INTO world_food_inventory(fruit) VALUES ('red'),('amber');`);
  if(red!==null){
   Object.assign(rules,{red:-red,amber:-amber});
   sqlite.exec("INSERT INTO world_food_inventory(fruit) VALUES ('red'),('amber')");
   for(const fruit of ["red","amber"]){
    const {result}=await step(DB,"eat_fruit",{fruit});
    assert.match(result.toolOutcome,/^Ate /);
   }
  }
  for(const path of ["one.txt","two.txt"])await step(DB,"write_document",{path,content:"A path in the garden."});
  sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.9)");
  const [on,off]=await restart();
  const treatment=await step(on,"think"),control=await step(off,"think",{},false);
  const facts=red===null?undefined:[
    `eat_fruit(amber): fullness +${amber} (n=1)`.replace("+-","-"),
    `eat_fruit(red): fullness +${red} (n=1)`.replace("+-","-"),
  ];
  compareRecall(treatment,control,facts);
  assert.equal(treatment.context.recentMemories.length,0);
  assert.equal(treatment.context.needsPercent.fullness,10);
  assert.doesNotMatch(control.payload.input,/Ate (amber|red)|(?:raised|lowered) fullness|fullness [+-]\d/i);
  assert.deepEqual(treatment.payload.tools.find(x=>x.name==="eat_fruit").parameters.properties.fruit.enum.sort(),["amber","red"]);
  const {observedActionHistory,...rest}=treatment.context;
  assert.deepEqual(rest,control.context);
 });
}

test("after reflection at critical fullness both trial arms retain the fruit that lowered fullness",async t=>{
 const {sqlite,DB,step,restart}=fixture(t,"Improve fullness");
 sqlite.exec(`UPDATE world_settings SET hunger_rate=0;
  UPDATE world SET state=json_set(state,'$.emotions.hunger',0.72);
  INSERT INTO world_food_inventory(fruit) VALUES ('red'),('red'),('amber');`);
 await step(DB,"eat_fruit",{fruit:"red"});
 await step(DB,"think");
 const [on,off]=await restart();
 const settings={REFLECTION_FOLLOW_THROUGH:"true"};
 const treatment=await step(on,"eat_fruit",{fruit:"red"},true,settings);
 const control=await step(off,"eat_fruit",{fruit:"red"},false,settings);
 compareRecall(treatment,control,["eat_fruit(red): fullness -18 (n=1)"]);
 assert.equal(treatment.context.criticalNeed,"fullness");
 assert.ok(!treatment.payload.tools.some(x=>x.name==="think"));
 assert.deepEqual(treatment.payload.tools.find(x=>x.name==="eat_fruit").parameters.properties.fruit.enum.sort(),["amber","red"]);
 for(const arm of [treatment,control])assert.match(arm.result.toolOutcome,/^Ate red/);
});

const rollout={ACTION_OUTCOME_MEMORY:undefined,ACTION_OUTCOME_RECORDING:"true",ACTION_OUTCOME_RECALL:"meals"};

test("adding a non-fruit to the engine enables eating and later recall without a memory rule",async t=>{
 const {sqlite,DB,step,restart}=fixture(t,"Improve fullness");
 const rules=LIVE_GARDEN_RULES.consumables;
 assert.equal(rules.carrot,undefined);
 t.after(()=>{delete rules.carrot});
 sqlite.exec(`UPDATE world_settings SET hunger_rate=0;
   UPDATE world SET state=json_set(state,'$.emotions.hunger',0.65);
   INSERT INTO garden_inventory(kind) VALUES ('carrot'),('carrot'),('tomato'),('watering_can');
   INSERT INTO world_food_inventory(fruit) VALUES ('red'),('red');`);
 const run=(name,args={})=>step(DB,name,args,false,rollout);
 const before=await run("think");
 assert.ok(!before.payload.tools.some(tool=>tool.name==="eat_item"));
 rules.carrot=-12; // Test world only. No effect is supplied in the prompt.
 const carrot=await run("eat_item",{item:"carrot"});
 assert.deepEqual(carrot.payload.tools.find(x=>x.name==="eat_item").parameters.properties.item.enum,["carrot"]);
 assert.equal(carrot.context.observedActionHistory,undefined);
 assert.doesNotMatch(carrot.payload.input,/hungerDelta|consumables|\+12 fullness/);
 assert.match(carrot.result.toolOutcome,/Ate carrot\. Fullness 35% → 47%/);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM garden_inventory WHERE kind='carrot'").get().n,1);
 const measured=checkedEvidence(sqlite,["eat_item","carrot",""],"EAT_OK");
 assert.equal(measured.changes[0].delta,12);
 const episode=JSON.parse(sqlite.prepare("SELECT outcome_json FROM episodic_memory WHERE subject='carrot' ORDER BY event_id DESC LIMIT 1").get().outcome_json);
 assert.equal(episode.needEffects[0].subjectId,"food:carrot");
 assert.equal(episode.item,"carrot");
 assert.equal(episode.fruit,undefined);
 await run("eat_fruit",{fruit:"red"});
 for(const path of ["one.txt","two.txt"])await run("write_document",{path,content:"Garden notes."});
 rules.carrot=6; // A changed hidden effect must not replace an observation until tried.
 const [on,off]=await restart();
 const observed=await step(on,"eat_item",{item:"carrot"},false,rollout);
 const control=await step(off,"eat_item",{item:"carrot"},false,{...rollout,ACTION_OUTCOME_RECALL:"off"});
 compareRecall(observed,control,["eat_fruit(red): fullness -18 (n=1)","eat_item(carrot): fullness +12 (n=1)"]);
 assert.match(observed.result.toolOutcome,/\(-6 percentage points\)/);
 const depleted=await step(on,"think",{},false,rollout);
 assert.ok(!depleted.payload.tools.some(tool=>tool.name==="eat_item"));
 assert.deepEqual(depleted.context.observedActionHistory,["eat_fruit(red): fullness -18 (n=1)"]);
});

test("meal scope records garden history without leaking a matching full-bag outcome",async t=>{
 const {sqlite,DB,step}=fixture(t,"Harvest the carrots");
 sqlite.exec(`UPDATE world_position SET x=9,y=10;
   UPDATE garden_plots SET planted_at=1,watered_at=2,crop='carrot' WHERE id='plot_001';`);
 for(let i=0;i<9;i++)sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
 const failure=await step(DB,"harvest_crop",{plotId:"plot_001"},false,rollout);
 assert.match(failure.result.toolOutcome,/Bag already full/);
 checkedEvidence(sqlite,["harvest_crop","carrot","bag_full"],"WRITE_ERROR");
 const next=await step(DB,"think",{},false,rollout);
 assert.equal(next.context.observedActionHistory,undefined);
 assert.equal(next.context.currentBlockers,undefined);
 assert.ok(next.context.availableActions.includes("harvest_crop"));
});

test("recording can be paused independently while keeping both foods available at critical fullness",async t=>{
 const {sqlite,DB,step}=fixture(t,"Improve fullness");
 sqlite.exec(`UPDATE world_settings SET hunger_rate=0;
   UPDATE world SET state=json_set(state,'$.emotions.hunger',0.72);
   INSERT INTO world_food_inventory(fruit) VALUES ('red'),('red'),('amber');`);
 await step(DB,"eat_fruit",{fruit:"red"},false,{...rollout,ACTION_OUTCOME_RECALL:"off"});
 await step(DB,"think",{},false,rollout);
 const next=await step(DB,"eat_fruit",{fruit:"amber"},false,{...rollout,
   REFLECTION_FOLLOW_THROUGH:"true",ACTION_OUTCOME_RECORDING:"false"});
 assert.deepEqual(next.context.observedActionHistory,["eat_fruit(red): fullness -18 (n=1)"]);
 assert.deepEqual(next.payload.tools.find(x=>x.name==="eat_fruit").parameters.properties.fruit.enum.sort(),["amber","red"]);
 assert.match(next.result.toolOutcome,/Ate amber/);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM action_outcomes").get().n,1);
});

test("discard outcomes come from committed deletions and survive a restart",async t=>{
 const {sqlite,DB,step,restart}=fixture(t,"Harvest the carrots");
 sqlite.exec(`INSERT INTO world_food_inventory(fruit) VALUES('blue'),('blue');
  INSERT INTO wildflower_inventory(kind) VALUES('wildflower'),('wildflower'),('flower_seed'),('flower_seed');`);
 for(const [name,args,target,event] of [
   ["discard_fruit",{fruit:"blue"},"blue","DISCARD_OK"],
   ["discard_wildflower",{kind:"wildflower"},"wildflower","FLOWER_DISCARDED"],
   ["discard_wildflower",{kind:"flower_seed"},"flower_seed","FLOWER_DISCARDED"]
 ]){
  await step(DB,name,args);
  const evidence=checkedEvidence(sqlite,[name,target,""],event);
  assert.deepEqual(evidence.changes,[{metric:"items",delta:-1},{metric:"bagSlotsFree",delta:1}]);
 }
 assert.equal(sqlite.prepare("SELECT count(*) n FROM world_food_inventory").get().n,1);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM wildflower_inventory").get().n,2);
 for(let i=0;i<6;i++)sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
 const [focus,meals]=await restart();
 const full=await step(focus,"discard_wildflower",{kind:"wildflower"},false,
   {ACTION_OUTCOME_MEMORY:"resources",ACTION_OUTCOME_RECORDING:"true"});
 const normal=await step(meals,"think",{},false,rollout);
 assert.deepEqual(full.payload.tools,normal.payload.tools);
 assert.deepEqual(full.context.currentResource,{bagSlotsFree:0});
 assert.equal(full.context.observedActionHistory.length,3);
 assert.ok(full.context.observedActionHistory.every(x=>x.includes("bagSlotsFree +1")&&!x.includes("items -1")));
 assert.equal(normal.context.observedActionHistory,undefined);
 assert.equal(normal.context.currentResource,undefined);
 const after=await step(focus,"think",{},false,{ACTION_OUTCOME_MEMORY:"resources"});
 assert.equal(after.context.garden.inventoryUsed,8);
 assert.equal(after.context.currentResource,undefined);
});

test("a missing inventory row cannot create a false discard observation",async t=>{
 const {sqlite,DB,step}=fixture(t,"Free space");
 sqlite.exec("INSERT INTO world_food_inventory(fruit) VALUES('red')");
 let stale=false;
 const raced={...DB,prepare(sql){
  if(!stale&&sql.startsWith("DELETE FROM world_food_inventory")){
    stale=true;
    sqlite.exec("DELETE FROM world_food_inventory");
  }
  return DB.prepare(sql);
 }};
 const turn=await step(raced,"discard_fruit",{fruit:"red"});
 assert.ok(stale);
 assert.match(turn.result.toolOutcome,/no longer in inventory/);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM action_outcomes").get().n,0);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM action_effects").get().n,0);
});
