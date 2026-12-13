import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const {actionOutcomeFacts,rememberActionOutcome,replaceRecallSlots}=await importTypeScript(new URL("../src/memory/action-outcome-recall.ts",import.meta.url));
const {mealActionOutcome}=await importTypeScript(new URL("../src/turn/action-outcome.ts",import.meta.url));
const migration=readFileSync(new URL("../migrations/048_action_outcomes.sql",import.meta.url),"utf8");
const meal=(item,before,after,censored=false)=>mealActionOutcome(item,before,after,censored);
function setup(){
 const h=isolatedWorld();
 h.sqlite.exec(migration);
 return h;
}

test("one indexed lookup contrasts learned, uncensored effects without guessing",async()=>{
 const {DB,sqlite}=setup();
 await rememberActionOutcome(DB,1,meal("red",57,39));
 await rememberActionOutcome(DB,2,meal("blue",57,57));
 await rememberActionOutcome(DB,3,meal("amber",57,92));
 await rememberActionOutcome(DB,3,meal("amber",57,92));
 await rememberActionOutcome(DB,4,meal("amber",95,100,true));
 await rememberActionOutcome(DB,1,meal("amber",59,94));
 assert.deepEqual({...sqlite.prepare("SELECT event_id,observations FROM action_outcomes WHERE lookup_key=?")
   .get('["eat_fruit","amber",""]')},{event_id:3,observations:1});
 assert.match(sqlite.prepare("EXPLAIN QUERY PLAN SELECT * FROM action_outcomes WHERE lookup_key IN (?,?)")
   .get("a","b").detail,/SEARCH .* USING INDEX/);
 let reads=0;
 const db={prepare(sql){reads++;return DB.prepare(sql)}};
 assert.deepEqual(await actionOutcomeFacts(db,{menu:{tools:["eat_fruit"],heldFruit:["red","blue","amber"]},garden:{},fullness:0.25}),
   ["Eating amber: +35 fullness points.","Eating red: -18 fullness points."]);
 assert.equal(reads,1);
 assert.deepEqual(await actionOutcomeFacts(db,{menu:{tools:["eat_fruit"],heldFruit:["blue"]},garden:{},fullness:0.25}),
   ["Eating blue: 0 fullness points."]);
 assert.deepEqual(await actionOutcomeFacts(db,{menu:{tools:["eat_fruit"],heldFruit:["amber"]},garden:{},fullness:0.77}),[]);
 assert.equal(reads,2);
});

test("harvest feedback transfers between plots but expires once space is free",async()=>{
 const {DB}=setup();
 await rememberActionOutcome(DB,1,{action:"harvest_crop",target:"carrot",location:"plot_001",result:"blocked",condition:"bag_full"});
 await rememberActionOutcome(DB,2,{action:"sell_item",target:"wildflower",result:"applied",changes:[{metric:"bagSlotsFree",delta:2}]});
 const context={fullness:0.7,menu:{tools:["harvest_crop","travel_to_object"],harvestPlotIds:["plot_004"],travelObjectIds:["store_001"],heldFruit:[],heldFlowerKinds:["wildflower"]},
  garden:{inventoryUsed:9,capacity:9,inventory:[],plots:[{id:"plot_004",crop:"carrot",ready:true}]}};
 const facts=await actionOutcomeFacts(DB,context);
 assert.match(facts[0],/carrot with a full bag yielded nothing/);
 assert.match(facts[1],/selling .* at the shop freed bag space/i);
 context.garden.inventoryUsed=8;
 assert.deepEqual(await actionOutcomeFacts(DB,context),[]);
 context.garden.inventoryUsed=9;
 context.menu.heldFlowerKinds=[];
 assert.equal((await actionOutcomeFacts(DB,context)).length,1);
});

test("memory facts replace existing recall space and never evict the critical slot",()=>{
 const critical={statement:"a".repeat(200),priorityEvidenceId:3};
 const ordinary={statement:"b".repeat(180)};
 const facts=["Eating amber: +35 fullness points.","Eating red: -18 fullness points."];
 assert.deepEqual(replaceRecallSlots([critical,ordinary],facts),{memories:[critical],facts});
 assert.deepEqual(replaceRecallSlots([critical],facts),{memories:[critical],facts:[]});
 assert.deepEqual(replaceRecallSlots([],[...facts]),{memories:[],facts:[]});
});

test("real decision tick reuses recall space; treatment does not add a model call or change the tool menu",async t=>{
 const {tick}=await loadWorldWorker();
 const payloads=[];
 t.mock.method(globalThis,"fetch",async(url,init)=>{
  assert.equal(String(url),"https://api.openai.com/v1/responses");
  payloads.push(JSON.parse(init.body));
  return Response.json({output:[{type:"function_call",name:"think",arguments:'{"text":"Offline test","intentDisposition":"keep"}'}]});
 });
 for(const rich of [false,true])for(const enabled of [false,true]){
  const {DB,sqlite}=setup();
  await rememberActionOutcome(DB,1,meal("red",57,39));
  await rememberActionOutcome(DB,2,meal("amber",57,92));
  sqlite.exec(`INSERT INTO world_food_inventory(fruit) VALUES('amber'),('red');
     UPDATE world SET state=json_set(state,'$.emotions.hunger',0.73)`);
  sqlite.prepare(`INSERT INTO consolidated_memories_v2(subject,statement,category,confidence,status,memory_kind)
     VALUES('food:amber',?,'experience',0.9,'established','semantic')`).run(
      "Amber fruit is present in the garden. The soft aura around a familiar tree is an observation from past visits, not a guarantee of stock. Multiple trips to the nearby path produced different views.");
  if(rich)sqlite.exec(`UPDATE world_position SET x=11,y=5;
     INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','test');
     INSERT INTO nimo_sketches(id,title,intention,status) VALUES(1,'Canopy study','Compare shade and open space','drawing');
     INSERT INTO world_food_inventory(fruit) VALUES('blue'),('amber'),('red');`);
  assert.equal((await tick({DB,OPENAI_API_KEY:"mock",COMPACT_CONTEXT:"true",...(enabled?{ACTION_OUTCOME_MEMORY:"true"}:{})},true)).status,"ok");
 }
 assert.equal(payloads.length,4);
 for(let i=0;i<payloads.length;i+=2){
 const [a,b]=payloads.slice(i,i+2).map(p=>JSON.parse(p.input.split("\n\n",3)[1]));
 assert.deepEqual(b.observedActionHistory,["Eating amber: +35 fullness points.","Eating red: -18 fullness points."]);
 assert.equal(a.observedActionHistory,undefined);
 assert.deepEqual(a.availableActions,b.availableActions);
 assert.deepEqual(payloads[i].tools,payloads[i+1].tools);
 assert.equal(a.recentMemories.length-b.recentMemories.length,1);
 assert.ok(payloads[i+1].input.length<payloads[i].input.length);
 }
 if(process.env.NIMO_ACTION_RECALL_PAYLOADS)writeFileSync(process.env.NIMO_ACTION_RECALL_PAYLOADS,JSON.stringify(payloads));
});

test("real harvest failure and settled sale become memory; an unconfirmed quote does not",async t=>{
 const {tick}=await loadWorldWorker();
 const env={DB:null,OPENAI_API_KEY:"mock",ACTION_OUTCOME_MEMORY:"true"};
 let choice;
 t.mock.method(globalThis,"fetch",async()=>Response.json({
  output:[{type:"function_call",name:choice.name,arguments:JSON.stringify({...choice.args,goal:null,intentDisposition:"keep"})}],
 }));
 const {DB,sqlite}=setup();env.DB=DB;
 // Put Nimo next to the live plot and use the real shared bag and sale rules.
 sqlite.exec(`UPDATE world_position SET x=9,y=10;
   UPDATE garden_plots SET planted_at=1,watered_at=2,crop='carrot' WHERE id='plot_001';
   INSERT INTO world_food_inventory(fruit) VALUES ('amber'),('amber'),('amber'),('amber'),('amber'),('amber'),('amber'),('amber'),('amber');`);
 choice={name:"harvest_crop",args:{plotId:"plot_001"}};
 assert.match((await tick(env,true)).toolOutcome,/bag already full/i);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM action_outcomes").get().n,1);
 sqlite.exec(`UPDATE world_position SET x=11,y=5;`);
 choice={name:"sell_item",args:{item:"amber"}};
 assert.match((await tick(env,true)).toolOutcome,/nothing sold yet/i);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM action_outcomes").get().n,1);
 choice={name:"confirm_sale",args:{quantity:2}};
 assert.match((await tick(env,true)).toolOutcome,/freed 2 bag slots?/i);
 assert.equal(JSON.parse(sqlite.prepare("SELECT outcome_json FROM action_outcomes WHERE lookup_key=?")
   .get('["sell_item","amber",""]').outcome_json).changes.find(c=>c.metric==="bagSlotsFree").delta,2);
});

test("a full-bag harvest prompt can recall a sale before Nimo reaches the shop",async t=>{
 const {tick}=await loadWorldWorker();
 const payloads=[];
 t.mock.method(globalThis,"fetch",async(url,init)=>{
  assert.equal(String(url),"https://api.openai.com/v1/responses");
  payloads.push(JSON.parse(init.body));
  return Response.json({output:[{type:"function_call",name:"think",arguments:'{"text":"Offline test","intentDisposition":"keep"}'}]});
 });
 for(const state of ["baseline","treatment","bag-space"]){
  const {DB,sqlite}=setup();
  sqlite.exec(`UPDATE world_position SET x=9,y=10;
    UPDATE world SET state=json_set(state,'$.currentGoal','Harvest the carrot');
    UPDATE garden_plots SET planted_at=1,watered_at=2,crop='carrot' WHERE id='plot_001';
    INSERT INTO world_food_inventory(fruit) VALUES ('amber'),('amber'),('amber'),('amber'),('amber'),('amber'),('amber'),('amber'),('amber');
    INSERT INTO consolidated_memories_v2(subject,statement,category,confidence,status,memory_kind) VALUES
      ('garden:harvest carrot','The carrot plot by the path was observed several times through different growth stages. The soil changed after watering, and the previous crop was ready after Nimo returned from a walk through the garden.', 'experience',0.9,'established','semantic');`);
  if(state==="bag-space")sqlite.exec("DELETE FROM world_food_inventory WHERE id=(SELECT MAX(id) FROM world_food_inventory)");
  await rememberActionOutcome(DB,1,{action:"harvest_crop",target:"carrot",result:"blocked",condition:"bag_full"});
  await rememberActionOutcome(DB,2,{action:"sell_item",target:"amber",result:"applied",changes:[{metric:"bagSlotsFree",delta:2}]});
  assert.equal((await tick({DB,OPENAI_API_KEY:"mock",COMPACT_CONTEXT:"true",
    ...(state!=="baseline"?{ACTION_OUTCOME_MEMORY:"true"}:{})},true)).status,"ok");
 }
 assert.equal(payloads.length,3);
 const [baseline,known,space]=payloads.map(p=>JSON.parse(p.input.split("\n\n",3)[1]));
 assert.equal(baseline.observedActionHistory,undefined);
 assert.equal(known.availableActions.some(a=>a.name==="sell_item"),false);
 assert.match(known.observedActionHistory[0],/carrot with a full bag/);
 assert.match(known.observedActionHistory[1],/Selling amber fruit at the shop freed bag space/);
 assert.deepEqual(known.availableActions,baseline.availableActions);
 assert.deepEqual(payloads[0].tools,payloads[1].tools);
 assert.ok(payloads[1].input.length<payloads[0].input.length);
 assert.equal(space.observedActionHistory,undefined);
});
