import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick}=await loadWorldWorker();

function fixture(t,name,args,setup,beforeReply){
 const {DB,sqlite}=isolatedWorld();
 t.after(()=>sqlite.close());
 sqlite.exec(setup);
 const requests=[];
 t.mock.method(globalThis,"fetch",async (_url,init)=>{
  requests.push(JSON.parse(init.body));
  beforeReply?.(sqlite);
  return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({
   ...args,goal:null,intentDisposition:"keep",
  })}]});
 });
 return {sqlite,requests,run:()=>tick({DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",INTENTION_PROGRESS:"true"},true),
  tool:i=>requests[i].tools.find(tool=>tool.name===name),
  saw:(i,msg)=>JSON.parse(requests[i].input.split("\n\n")[1]).recentExperiences.some(e=>e.content.includes(msg))};
}

const flowers=n=>"INSERT INTO wildflower_inventory(kind) VALUES "+Array(n).fill("('wildflower')").join(",")+";";
const removeFlower="DELETE FROM wildflower_inventory WHERE id=(SELECT min(id) FROM wildflower_inventory);";
const count=(db,table)=>db.prepare("SELECT count(*) n FROM "+table).get().n;

test("fruit picking reports shared bag capacity, then succeeds at the same tree when space opens",async t=>{
 const f=fixture(t,"pick_fruit",{treeId:"tree_003"},`
  UPDATE world_position SET x=7,y=5;
  UPDATE world_food_trees SET last_seen_stock=2,seen_fruit='red',last_inspected_at='2026-12-07T08:00:00Z' WHERE id='tree_003';
  INSERT INTO world_food_inventory(fruit) VALUES('amber');
  INSERT INTO garden_inventory(kind) VALUES('watering_can');
  ${flowers(7)}`);
 const stock=()=>f.sqlite.prepare("SELECT stock FROM world_food_trees WHERE id='tree_003'").get().stock;
 const before=stock();
 assert.match((await f.run()).toolOutcome,/bag is full. Free one slot to pick fruit/);
 assert.deepEqual(f.tool(0).parameters.properties.treeId.enum,["tree_003"]);
 assert.equal(stock(),before);
 assert.equal(count(f.sqlite,"world_food_inventory"),1);
 f.sqlite.exec(removeFlower);
 assert.match((await f.run()).toolOutcome,/PICK OK/);
 assert.equal(stock(),before-1);
 assert.equal(count(f.sqlite,"world_food_inventory"),2);
 assert.ok(f.saw(1,"Free one slot to pick fruit"));
 f.sqlite.exec("UPDATE world_position SET x=0,y=0;");
 await f.run();
 assert.equal(f.tool(2),undefined);
});

test("standing on a visible wildflower patch permits picking without bypassing the two-slot rule",async t=>{
 let first=true;
 const f=fixture(t,"pick_flowers",{patchId:"wildflowers_001"},`
   UPDATE world_position SET x=13,y=11;
   ${flowers(7)}`,db=>{if(first){first=false;db.exec(flowers(1));}});
 const blooms=()=>f.sqlite.prepare("SELECT blooms FROM wildflower_patches WHERE id='wildflowers_001'").get().blooms;
 assert.match((await f.run()).toolOutcome,/two free bag slots/);
 assert.deepEqual(f.tool(0).parameters.properties.patchId.enum,["wildflowers_001"]);
 const view=i=>JSON.parse(f.requests[i].input.split("\n\n")[1]).perception;
 assert.deepEqual(view(0).position,{x:14,y:12});
 assert.deepEqual(view(0).wildflowers.find(p=>p.id==="wildflowers_001"),
  {id:"wildflowers_001",x:14,y:12,blooms:3,inReach:true});
 assert.equal(blooms(),3);
 assert.equal(count(f.sqlite,"wildflower_inventory"),8);
 f.sqlite.exec(removeFlower);
 assert.match((await f.run()).toolOutcome,/Picked a wildflower/);
 assert.equal(blooms(),2);
 assert.ok(f.saw(1,"two free bag slots"));
 f.sqlite.exec("UPDATE wildflower_patches SET blooms=0,regrow_at=NULL WHERE id='wildflowers_001'");
 await f.run();
 assert.deepEqual(view(2).wildflowers.find(p=>p.id==="wildflowers_001"),
  {id:"wildflowers_001",x:14,y:12,blooms:0,inReach:true});
 assert.equal(f.tool(2),undefined);
 f.sqlite.exec("UPDATE world_position SET x=12,y=10; UPDATE wildflower_patches SET blooms=3 WHERE id='wildflowers_001'");
 await f.run();
 assert.deepEqual(view(3).wildflowers.find(p=>p.id==="wildflowers_001"),
  {id:"wildflowers_001",x:14,y:12,blooms:3,inReach:false});
 assert.equal(f.tool(3),undefined);
 assert.equal(blooms(),3);
});

test("flower prerequisite is visible before any failure and reopens at two free slots",async t=>{
 const {DB,sqlite}=isolatedWorld();
 t.after(()=>sqlite.close());
 sqlite.exec(`
   UPDATE world_position SET x=13,y=11;
   UPDATE world_settings SET hunger_rate=0;
   INSERT INTO garden_inventory(kind) VALUES('watering_can');
   INSERT INTO world_food_inventory(fruit) VALUES('amber');
   ${flowers(7)}
   INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES('wildflowers_test',0,0,3,0);
 `);
 t.mock.method(Math,"random",()=>0.5);
 const actions=[
  ["discard_wildflower",{kind:"wildflower"}],
  ["discard_wildflower",{kind:"wildflower"}],
  ["pick_flowers",{patchId:"wildflowers_test"}],
  ["discard_wildflower",{kind:"wildflower"}],
 ];
 const requests=[];
 t.mock.method(globalThis,"fetch",async (_url,init)=>{
  const [name,args]=actions[requests.length];
  requests.push(JSON.parse(init.body));
  return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({...args,goal:null,intentDisposition:"keep"})}]});
 });
 const run=()=>tick({DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true"},true);
 const tool=(i,name)=>requests[i].tools.find(t=>t.name===name);
 const ctx=i=>JSON.parse(requests[i].input.split("\n\n")[1]);
 await run();
 assert.equal(ctx(0).garden.bagSlotsFree,0);
 assert.match(ctx(0).flowerPickingBlocked,/Free 2 more slot/);
 assert.equal(tool(0,"pick_flowers"),undefined);
 assert.ok(tool(0,"discard_wildflower"));
 sqlite.exec("UPDATE world_position SET x=0,y=0");
 await run();
 assert.equal(ctx(1).garden.bagSlotsFree,1);
 assert.match(ctx(1).flowerPickingBlocked,/Free 1 more slot/);
 assert.equal(tool(1,"pick_flowers"),undefined);
 assert.match((await run()).toolOutcome,/Picked a wildflower/);
 assert.equal(ctx(2).garden.bagSlotsFree,2);
 assert.equal(ctx(2).flowerPickingBlocked,undefined);
 assert.deepEqual(tool(2,"pick_flowers").parameters.properties.patchId.enum,["wildflowers_test"]);
 await run();
 assert.match(ctx(3).flowerPickingBlocked,/Free 1 more slot/);
 assert.equal(tool(3,"pick_flowers"),undefined);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='FLOWERS_PICKED'").get().n,1);
});

test("a dry plot exposes the watering prerequisite instead of offering a no-op",async t=>{
 const f=fixture(t,"water_plot",{plotId:"plot_001"},`
  UPDATE world_position SET x=10,y=9;
  UPDATE garden_plots SET planted_at=1 WHERE id='plot_001';`);
 const watered=()=>f.sqlite.prepare("SELECT watered_at FROM garden_plots WHERE id='plot_001'").get().watered_at;
 const ctx=i=>JSON.parse(f.requests[i].input.split("\n\n")[1]);
 await f.run();
 assert.equal(f.tool(0),undefined);
 assert.match(ctx(0).watering,/plot_001: no can.*well.*take and fill/i);
 assert.equal(watered(),null);
 f.sqlite.exec("INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',0)");
 await f.run();
 assert.equal(f.tool(1),undefined);
 assert.match(ctx(1).watering,/plot_001: can empty.*well.*fill_can/i);
 assert.equal(watered(),null);
 assert.equal(count(f.sqlite,"garden_transactions"),0);
 f.sqlite.exec("UPDATE garden_inventory SET water_units=1 WHERE kind='watering_can'");
 assert.match((await f.run()).toolOutcome,/WATER_PLOT OK/);
 assert.deepEqual(f.tool(2).parameters.properties.plotId.enum,["plot_001"]);
 assert.equal(ctx(2).watering,undefined);
 assert.ok(watered()>0);
 await f.run();
 assert.equal(f.tool(3),undefined);
 assert.equal(ctx(3).watering,"plot_001: already watered; harvest when ready.");
 assert.equal(count(f.sqlite,"garden_transactions"),1);
});

test("watering still handles the can becoming empty between selection and execution",async t=>{
 const f=fixture(t,"water_plot",{plotId:"plot_001"},`
  UPDATE world_position SET x=10,y=9;
  INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',1);
  UPDATE garden_plots SET planted_at=1 WHERE id='plot_001';`,sqlite=>{
    sqlite.exec("UPDATE garden_inventory SET water_units=0 WHERE kind='watering_can'");
  });
 assert.match((await f.run()).toolOutcome,/Your watering can is empty/);
 assert.equal(count(f.sqlite,"garden_transactions"),0);
 await f.run();
 assert.equal(f.tool(1),undefined);
 assert.ok(f.saw(1,"Your watering can is empty"));
});

test("taking the can explains a full bag at the well and cannot duplicate the can",async t=>{
 const f=fixture(t,"take_can",{},`
  UPDATE world_position SET x=10,y=6;
  ${flowers(9)}`);
 assert.match((await f.run()).toolOutcome,/Free one slot to take a watering can/);
 assert.ok(f.tool(0));
 assert.equal(count(f.sqlite,"garden_inventory"),0);
 f.sqlite.exec(removeFlower);
 assert.match((await f.run()).toolOutcome,/Picked up an empty watering can/);
 assert.ok(f.saw(1,"Free one slot to take a watering can"));
 assert.equal(count(f.sqlite,"garden_inventory"),1);
 await f.run();
 assert.equal(f.tool(2),undefined);
 assert.equal(count(f.sqlite,"garden_inventory"),1);
});

const context=(f,i)=>JSON.parse(f.requests[i].input.split("\n\n")[1]);
function latestActionOutcome(sqlite){
 const r=sqlite.prepare("SELECT outcome_json FROM episodic_memory ORDER BY event_id DESC LIMIT 1").get();
 return JSON.parse(r.outcome_json).actionOutcome;
}

test("harvest records a confirmed no-op or committed changes, without pre-action notices",async t=>{
 const f=fixture(t,"harvest_crop",{plotId:"plot_001"},`
   UPDATE world_position SET x=9,y=10;
   UPDATE garden_plots SET planted_at=1,watered_at=2,crop='carrot' WHERE id='plot_001';
   ${flowers(9)}`);
 assert.match((await f.run()).toolOutcome,/Bag already full/);
 assert.equal(context(f,0).currentBlockers,undefined);
 assert.deepEqual(latestActionOutcome(f.sqlite),{
   action:"harvest_crop",target:"carrot",location:"plot_001",result:"blocked",condition:"bag_full",missing:1,
 });
 f.sqlite.exec(removeFlower);
 assert.match((await f.run()).toolOutcome,/HARVEST_CROP OK/);
 assert.equal(context(f,1).currentBlockers,undefined);
 assert.deepEqual(f.tool(0),f.tool(1));
 assert.deepEqual(latestActionOutcome(f.sqlite),{
   action:"harvest_crop",target:"carrot",location:"plot_001",result:"applied",
   changes:[{metric:"items",delta:1},{metric:"bagSlotsFree",delta:-1}],
   transitions:[{fact:"plotStage",before:"ready",after:"empty"}],
 });
});

test("buying records resource failures and committed changes using item rules",async t=>{
 const f=fixture(t,"buy_item",{itemId:"carrot_seeds"},`
  UPDATE world_position SET x=7,y=4;
  UPDATE vending_state SET coins=1,inspected_at='2026-12-08T00:00:00Z';
  ${flowers(9)}`);
 assert.match((await f.run()).toolOutcome,/cost 3 coins/);
 assert.equal(context(f,0).currentBlockers,undefined);
 assert.equal(latestActionOutcome(f.sqlite).condition,"insufficient_coins");
 f.sqlite.exec("UPDATE vending_state SET coins=3");
 assert.match((await f.run()).toolOutcome,/Inventory full/);
 assert.equal(latestActionOutcome(f.sqlite).condition,"bag_full");
 f.sqlite.exec(removeFlower);
 assert.match((await f.run()).toolOutcome,/Bought carrot seeds for 3 coins/);
 assert.deepEqual(f.tool(0),f.tool(2));
 assert.deepEqual(latestActionOutcome(f.sqlite),{action:"buy_item",target:"carrot_seeds",result:"applied",
   changes:[{metric:"coins",delta:-3},{metric:"items",delta:1},{metric:"bagSlotsFree",delta:-1}]});
 assert.equal(f.sqlite.prepare("SELECT coins FROM vending_state").get().coins,0);
});

test("equipment purchases do not use a bag slot",async t=>{
 const f=fixture(t,"buy_item",{itemId:"mining_helmet"},`
  UPDATE world_position SET x=7,y=4;
  UPDATE vending_state SET coins=50,inspected_at='2026-12-08T00:00:00Z';
  ${flowers(9)}`);
 assert.match((await f.run()).toolOutcome,/Bought and put on the mining helmet/);
 assert.deepEqual(latestActionOutcome(f.sqlite),{action:"buy_item",target:"mining_helmet",result:"applied",
   changes:[{metric:"coins",delta:-50}],transitions:[{fact:"ownership",before:"not_owned",after:"owned"}]});
 assert.equal(count(f.sqlite,"wildflower_inventory"),9);
});


test("a purchase reports no change if the coins change before execution",async t=>{
 const f=fixture(t,"buy_item",{itemId:"carrot_seeds"},
  `UPDATE world_position SET x=7,y=4;
    UPDATE vending_state SET coins=3,inspected_at='2026-12-08T00:00:00Z';`,
  sqlite=>sqlite.exec("UPDATE vending_state SET coins=2"));
 assert.match((await f.run()).toolOutcome,/cost 3 coins/);
 assert.equal(context(f,0).currentBlockers,undefined);
 assert.equal(latestActionOutcome(f.sqlite).condition,"insufficient_coins");
 assert.equal(count(f.sqlite,"garden_inventory"),0);
 assert.equal(f.sqlite.prepare("SELECT coins FROM vending_state").get().coins,2);
});
