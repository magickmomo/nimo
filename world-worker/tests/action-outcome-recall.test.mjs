import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const {actionOutcomeFacts,rememberActionOutcome,actionEvidenceQuery,recallActionOutcomes}=await importTypeScript(new URL("../src/memory/index.ts",import.meta.url));
const {mealActionOutcome}=await importTypeScript(new URL("../src/turn/action-outcome.ts",import.meta.url));
const migration=readFileSync(new URL("../migrations/049_action_effects.sql",import.meta.url),"utf8");
const meal=(item,before,after,censored=false)=>mealActionOutcome(item,before,after,censored);
const setup=isolatedWorld;

test("upgrading 048 keeps only one measured sample from an older multi-event summary",async()=>{
 const {DB,sqlite}=setup();
 sqlite.exec("DROP TABLE action_effects; DROP INDEX action_outcomes_by_target_location");
 sqlite.prepare("INSERT INTO action_outcomes VALUES(?,?,?,?)").run('["eat_fruit","red",""]',8,5,JSON.stringify(meal("red",57,39)));
 sqlite.exec(migration);
 sqlite.exec(migration);
 await rememberActionOutcome(DB,9,meal("red",57,59));
 const facts=await actionOutcomeFacts(DB,{options:[{action:"eat_fruit",target:"red"}],needs:[]});
 assert.deepEqual(facts,["eat_fruit(red): fullness mean -8 [-18,+2] (n=2)"]);
 sqlite.close();
});

test("indexed lookup keeps every offered meal including neutral effects and ignores censored, duplicate and stale samples",async()=>{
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
 const meals=(...fruits)=>actionOutcomeFacts(db,{options:fruits.map(target=>({action:"eat_fruit",target})),needs:["fullness"]});
 assert.deepEqual(await meals("red","blue","amber","unknown"),
   ["eat_fruit(amber): fullness +35 (n=1)","eat_fruit(blue): fullness 0 (n=1)","eat_fruit(red): fullness -18 (n=1)"]);
 assert.equal(reads,1);
 assert.deepEqual(await meals("blue"),["eat_fruit(blue): fullness 0 (n=1)"]);
 assert.deepEqual(await meals(),[]);
 assert.equal(reads,2);
 await rememberActionOutcome(DB,5,meal("red",40,50));
 await rememberActionOutcome(DB,5,meal("red",40,48));
 assert.deepEqual(await meals("red"),["eat_fruit(red): fullness mean -4 [-18,+10] (n=2)"]);
});

test("a familiar target at a reachable location can be recalled by metric without a named solution",async()=>{
 const {DB,sqlite}=setup();
 await rememberActionOutcome(DB,1,{action:"deposit",target:"stone",location:"chest",result:"applied",changes:[{metric:"bagSlotsFree",delta:1}]});
 const q={options:[],carried:["stone"],locations:["chest"],needs:["bagSlotsFree"]};
 let plan;
 const db={prepare(sql){return {bind(...args){
   plan=sqlite.prepare("EXPLAIN QUERY PLAN "+sql).all(...args).map(r=>r.detail).join("\n");
   return DB.prepare(sql).bind(...args);
 }}}};
 assert.deepEqual(await actionOutcomeFacts(db,q),["deposit(stone) (last at chest): bagSlotsFree +1 (n=1)"]);
 assert.match(plan,/SEARCH .*action_outcomes_by_target_location/);
 assert.match(plan,/SEARCH e USING PRIMARY KEY/);
 assert.doesNotMatch(plan,/SCAN (a |action_outcomes|action_effects)/);
 for(const change of [{carried:["other"]},{locations:["elsewhere"]},{needs:["coins"]}]){
   assert.deepEqual(await actionOutcomeFacts(DB,{...q,...change}),[]);
 }
});

test("conditions expire, purchase observations remain, and unknown items have no inferred effects",async()=>{
 const {DB}=setup();
 const ctx={menu:{tools:["buy_item"],vendingItemIds:["pen","paper"],heldFruit:[],heldFlowerKinds:[]},
   garden:{plots:[],inventory:[],inventoryUsed:0,capacity:9},needs:[],vending:{coins:1,inspected:true,items:[{id:"pen",price:2}]}};
 await rememberActionOutcome(DB,1,{action:"buy_item",target:"pen",result:"blocked",condition:"insufficient_coins"});
 await rememberActionOutcome(DB,2,{action:"buy_item",target:"pen",result:"applied",changes:[{metric:"coins",delta:-2}]});
 const recall=()=>actionOutcomeFacts(DB,actionEvidenceQuery(ctx));
 assert.deepEqual(await recall(),["buy_item(pen): coins -2 (n=1)","buy_item(pen) failed with insufficient_coins (n=1)"]);
 ctx.vending.coins=2;
 assert.deepEqual(await recall(),["buy_item(pen): coins -2 (n=1)"]);
});

test("fact budget is independent of ordinary recall and insensitive to effect sign",async()=>{
 const {DB}=setup();
 const options=Array.from({length:10},(_,i)=>({action:"try",target:"item_"+i}));
 for(const [i,o] of options.entries())await rememberActionOutcome(DB,i+1,{...o,result:"applied",changes:[{metric:"coins",delta:i-5}]});
 const facts=await actionOutcomeFacts(DB,{options,needs:[]});
 assert.equal(facts.length,4);
 assert.ok(Buffer.byteLength(JSON.stringify({observedActionHistory:facts}))<=384);
 assert.ok(facts.every(f=>f.includes("coins -")));
});

test("real decision tick preserves ordinary recall; treatment does not add a model call or change the tool menu",async t=>{
 const {tick}=await loadWorldWorker();
 const payloads=[];
 t.mock.method(globalThis,"fetch",async(url,init)=>{
  assert.equal(String(url),"https://api.openai.com/v1/responses");
  const request=JSON.parse(init.body);
  payloads.push(request);
  if(request.tools[0].name==="decide_turn")return Response.json({output:[{type:"function_call",name:"decide_turn",
    arguments:JSON.stringify({now:{action:"remember",text:"Offline test",intentDisposition:"keep"},next:[]})}]});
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
  const flags=rich?{ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",INTENTION_PROGRESS:"true",
    STRUCTURED_THINKING:"true",REFLECTION_COMMITMENTS:"true",REFLECTION_FOLLOW_THROUGH:"true",
    SOCIAL_DRAFTS_ENABLED:"true",DISCOVERY_MARKER_ENABLED:"true"}:{};
  assert.equal((await tick({DB,OPENAI_API_KEY:"mock",COMPACT_CONTEXT:"true",...flags,
    ACTION_OUTCOME_RECORDING:"true",ACTION_OUTCOME_RECALL:enabled?"meals":"off"},true)).status,"ok");
  sqlite.close();
 }
 assert.equal(payloads.length,4);
 for(let i=0;i<payloads.length;i+=2){
 const [a,b]=payloads.slice(i,i+2).map(p=>JSON.parse(p.input.split("\n\n",3)[1]));
 assert.deepEqual(b.observedActionHistory,["eat_item(amber): fullness +35 (n=1)","eat_item(red): fullness -18 (n=1)"]);
 assert.equal(a.observedActionHistory,undefined);
 assert.deepEqual(a.availableActions,b.availableActions);
 assert.deepEqual(payloads[i].tools,payloads[i+1].tools);
 assert.deepEqual(a.recentMemories,b.recentMemories);
 assert.ok(payloads[i+1].input.length-payloads[i].input.length<=385);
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
 for(const state of ["baseline","treatment","bag-space","contextual"]){
  const {DB,sqlite}=setup();
  sqlite.exec(`UPDATE world_position SET x=9,y=10;
    UPDATE world SET state=json_set(state,'$.currentGoal','Harvest the carrot');
    UPDATE garden_plots SET planted_at=1,watered_at=2,crop='carrot' WHERE id='plot_001';
    INSERT INTO world_food_inventory(fruit) VALUES ('amber'),('amber'),('amber'),('amber'),('amber'),('amber'),('amber'),('amber'),('amber');
    INSERT INTO consolidated_memories_v2(subject,statement,category,confidence,status,memory_kind) VALUES
      ('garden:harvest carrot','The carrot plot by the path was observed several times through different growth stages. The soil changed after watering, and the previous crop was ready after Nimo returned from a walk through the garden.', 'experience',0.9,'established','semantic');`);
  if(state==="bag-space")sqlite.exec("DELETE FROM world_food_inventory WHERE id=(SELECT MAX(id) FROM world_food_inventory)");
  await rememberActionOutcome(DB,1,{action:"harvest_crop",target:"carrot",result:"blocked",condition:"bag_full"});
  await rememberActionOutcome(DB,2,{action:"sell_item",target:"amber",location:"store_001",result:"applied",changes:[{metric:"bagSlotsFree",delta:2}]});
  assert.equal((await tick({DB,OPENAI_API_KEY:"mock",COMPACT_CONTEXT:"true",
    ACTION_OUTCOME_MEMORY:state==="baseline"?"control":"true",
    ACTION_OUTCOME_RECALL:state==="contextual"?"contextual":undefined},true)).status,"ok");
 }
 assert.equal(payloads.length,4);
 const [baseline,known,space,contextual]=payloads.map(p=>JSON.parse(p.input.split("\n\n",3)[1]));
 assert.equal(baseline.observedActionHistory,undefined);
 assert.equal(known.availableActions.some(a=>a.name==="sell_item"),false);
 assert.match(known.observedActionHistory[0],/carrot.*failed with bag_full/);
 assert.match(known.observedActionHistory[1],/sell_item.*amber.*store_001.*bagSlotsFree \+2/);
 assert.deepEqual(known.availableActions,baseline.availableActions);
 assert.deepEqual(payloads[0].tools,payloads[1].tools);
 assert.ok(!payloads[0].input.includes("free after"));
 assert.equal(space.observedActionHistory,undefined);
 assert.deepEqual(contextual.observedActionHistory,known.observedActionHistory);
 assert.deepEqual(contextual.availableActions,known.availableActions);
 const requestBytes=p=>Buffer.byteLength(JSON.stringify(p));
 assert.ok(requestBytes(payloads[3])-requestBytes(payloads[0])<=384);
 if (process.env.NIMO_ACTION_RECALL_PAYLOADS)
   writeFileSync(process.env.NIMO_ACTION_RECALL_PAYLOADS+".full-bag",JSON.stringify([payloads[0],payloads[3]]));
});

test("unified meal recall uses legacy fruit evidence and prefers a single current fact",async t=>{
 const {DB,sqlite}=setup();
 t.after(()=>sqlite.close());
 await rememberActionOutcome(DB,1,meal("amber",30,65));
 await rememberActionOutcome(DB,2,meal("blue",30,30));
 await rememberActionOutcome(DB,3,mealActionOutcome("carrot",30,55,false,"eat_item"));
 const query={
   menu:{tools:["eat_item"],heldFruit:["amber","blue"],edibleItems:["amber","blue","carrot"],heldFlowerKinds:[],pickTreeIds:[],travelObjectIds:["tree_004"]},
   garden:{plots:[],inventory:[],inventoryUsed:3,capacity:9},
   fullness:0.3,scope:"meals",
 };
 assert.deepEqual(await recallActionOutcomes(DB,query),[
   "eat_item(amber): fullness +35 (n=1)","eat_item(blue): fullness unchanged (n=1)","eat_item(carrot): fullness +25 (n=1)",
 ]);
 const remote={...query,scope:"contextual",
   menu:{...query.menu,heldFruit:[],edibleItems:[]},
   foodTrees:[{id:"tree_004",seen_fruit:"amber",last_seen_stock:2}]};
 assert.deepEqual(await recallActionOutcomes(DB,remote),["eat_item(amber): fullness +35 (n=1)"]);
 await rememberActionOutcome(DB,4,mealActionOutcome("amber",30,65,false,"eat_item"));
 assert.deepEqual(await recallActionOutcomes(DB,remote),["eat_item(amber): fullness +35 (n=2)"]);
 // Previously observed neutral food stays recognizable before picking, even
 // when its tree is currently empty/out of reach.
 const known={...remote,fullness:0.3,menu:{...remote.menu,travelObjectIds:[]},
   foodTrees:[{id:"tree_004",seen_fruit:"amber",last_seen_stock:0},{id:"tree_005",seen_fruit:"blue",last_seen_stock:0},{id:"tree_006",seen_fruit:null,last_seen_stock:null}]};
 assert.deepEqual(await recallActionOutcomes(DB,known),["eat_item(amber): fullness +35 (n=2)","eat_item(blue): fullness unchanged (n=1)"]);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM action_outcomes").get().n,4);
});

test("known fruit measurements reach both cognition paths before picking at comfortable fullness",async()=>{
 const {DB,sqlite}=isolatedWorld();
 try{
  await rememberActionOutcome(DB,1,meal("blue",80,80));
  await rememberActionOutcome(DB,2,meal("amber",35,70));
  const context={menu:{tools:["pick_fruit"],heldFruit:[],edibleItems:[],heldFlowerKinds:[],pickTreeIds:["tree_002"],travelObjectIds:["tree_004"],saleItems:[],vendingItemIds:[]},
   garden:{plots:[],inventory:[],inventoryUsed:0,capacity:9},fullness:0.8,scope:"contextual",
   foodTrees:[{id:"tree_002",seen_fruit:"blue",last_seen_stock:2},{id:"tree_004",seen_fruit:"amber",last_seen_stock:2}]};
  assert.deepEqual(await recallActionOutcomes(DB,context),["eat_item(amber): fullness +35 (n=1)","eat_item(blue): fullness unchanged (n=1)"]);
 }finally{sqlite.close();}
});
