import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick}=await loadWorldWorker();

function fixture(t,name,args,setup){
 const {DB,sqlite}=isolatedWorld();
 t.after(()=>sqlite.close());
 sqlite.exec(setup);
 const requests=[];
 t.mock.method(globalThis,"fetch",async (_url,init)=>{
  requests.push(JSON.parse(init.body));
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

test("a blooming patch reports the two-slot rule without losing a bloom",async t=>{
 const f=fixture(t,"pick_flowers",{patchId:"wildflowers_001"},`
   UPDATE world_position SET x=12,y=11;
   ${flowers(8)}`);
 const blooms=()=>f.sqlite.prepare("SELECT blooms FROM wildflower_patches WHERE id='wildflowers_001'").get().blooms;
 assert.match((await f.run()).toolOutcome,/two free bag slots/);
 assert.deepEqual(f.tool(0).parameters.properties.patchId.enum,["wildflowers_001"]);
 assert.equal(blooms(),3);
 assert.equal(count(f.sqlite,"wildflower_inventory"),8);
 f.sqlite.exec(removeFlower);
 assert.match((await f.run()).toolOutcome,/Picked a wildflower/);
 assert.equal(blooms(),2);
 assert.ok(f.saw(1,"two free bag slots"));
});

test("only adjacent dry plots are offered; watering distinguishes a missing and empty can",async t=>{
 const f=fixture(t,"water_plot",{plotId:"plot_001"},`
  UPDATE world_position SET x=10,y=9;
  UPDATE garden_plots SET planted_at=1 WHERE id='plot_001';`);
 const watered=()=>f.sqlite.prepare("SELECT watered_at FROM garden_plots WHERE id='plot_001'").get().watered_at;
 assert.match((await f.run()).toolOutcome,/You need a watering can/);
 assert.deepEqual(f.tool(0).parameters.properties.plotId.enum,["plot_001"]);
 assert.equal(watered(),null);
 f.sqlite.exec("INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',0)");
 assert.match((await f.run()).toolOutcome,/Your watering can is empty/);
 assert.equal(watered(),null);
 assert.ok(f.saw(1,"You need a watering can"));
 f.sqlite.exec("UPDATE garden_inventory SET water_units=1 WHERE kind='watering_can'");
 assert.match((await f.run()).toolOutcome,/WATER_PLOT OK/);
 assert.ok(watered()>0);
 assert.ok(f.saw(2,"Your watering can is empty"));
 await f.run();
 assert.equal(f.tool(3),undefined);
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
