import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript} from "./import-typescript.mjs";

const {buildCapabilityCatalogue} = await importTypeScript(new URL("../src/capability-catalogue.ts",import.meta.url));

const menu = {tools:["travel_to","write_document"],inspectDirections:[],noteObjectIds:[],pickTreeIds:[],heldFruit:[],
  vendingItemIds:[],gardenPlotIds:[],gardenTools:[],saleItems:[]};

test("separate unavailable actions remain explainable without becoming executable", () => {
  const garden = {inventory:[{id:1,kind:"watering_can",water_units:3},{id:2,kind:"crop",water_units:0}],
    plots:[{id:"plot_001",x:10,y:10,planted_at:null,watered_at:null,ready:false,stage:"empty"}],
    capacity:9,inventoryUsed:2,coins:0};
  const food = {inventory:[{fruit:"blue"}],trees:[],capacity:9};
  const vending = {inspected:true,coins:0,items:[{id:"seed_packet",price:2}]};
  const capabilities = buildCapabilityCatalogue(menu,garden,food,vending,
    ["plot_001","well_001","store_001","vending_001"]);
  const planting = capabilities.find(item=>item.action==="plant_seed");
  const selling = capabilities.find(item=>item.action==="sell_item");
  const buying = capabilities.find(item=>item.action==="buy_item");
  assert.equal(planting.availableNow,false);
  assert.ok(planting.requirements.some(r=>r.includes("Obtain a seed packet")));
  assert.equal(selling.availableNow,false);
  assert.deepEqual(selling.requirements,["At store_001, per item: crop = +3 coins, +1 bag slot (8 free after); blue = +1 coin, +1 bag slot (8 free after)"]);
  assert.ok(buying.requirements.includes("Have sufficient coins and free inventory capacity"));
  assert.deepEqual(menu.tools,["travel_to","write_document"]);
});

test("seed possession updates prerequisites without bypassing location restrictions", () => {
  const garden = {inventory:[{id:1,kind:"carrot_seeds",water_units:0}],plots:[],
    capacity:9,inventoryUsed:1,coins:0};
  const caps = buildCapabilityCatalogue(menu,garden,{inventory:[],trees:[],capacity:9},
    {inspected:false,coins:0,items:[]},["plot_001"]);
  const plant = caps.find(c=>c.action==="plant_seed");
  assert.ok(plant.requirements.includes("Seed packet held"));
  assert.equal(plant.availableNow,false);
});


test("shop menu lists only executable, held kinds with counts and exact prices",()=>{
  const garden={inventory:[{id:1,kind:"watering_can",water_units:3}],plots:[],capacity:9,inventoryUsed:8,coins:0};
  const food={inventory:[{fruit:"amber"}],trees:[],capacity:9};
  const vending={inspected:true,coins:0,items:[]};
  const get=(menu,known)=>buildCapabilityCatalogue(menu,garden,food,vending,known).find(row=>row.action==="sell_item");
  const offered={...menu,tools:["sell_item"],saleItems:["crop","amber","wildflower","flower_seed","tomato"],saleCounts:new Map([["crop",2],["amber",1],["wildflower",4],["flower_seed",1]])};
  assert.deepEqual(get(offered,[]),{
    action:"sell_item",availableNow:true,purpose:"Sell carried saleable items for coins",
    requirements:["Shop (coins each): crop ×2 at 3; amber ×1 at 1; wildflower ×4 at 1"],
  });
  const away={...menu,heldFlowerKinds:["wildflower","flower_seed"]};
  assert.deepEqual(get(away,["store_001"]).requirements,["At store_001, per item: amber/wildflower = +1 coin, +1 bag slot (2 free after)"]);
  assert.equal(get(away,["store_001"]).availableNow,false);
  assert.deepEqual(get(away,[]).requirements,["Find the general store"]);
});
