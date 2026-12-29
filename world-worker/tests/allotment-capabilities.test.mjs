import test from "node:test";
import assert from "node:assert/strict";
import {allotmentOffers,allotmentBlocker,feasibleAllotmentTail} from "../src/decision/allotment-capabilities.ts";
const plots=[{id:"plot_001",stage:"empty",ready:false},{id:"plot_002",stage:"dry",ready:false},{id:"plot_003",stage:"ready",ready:true,crop:"carrot"}];
const garden={inventory:[],plots,capacity:9,inventoryUsed:9};
test("exact crop capability projection agrees with blockers and resources",()=>{
 const full=allotmentOffers(garden,plots.map(p=>p.id));
 assert.deepEqual(full.plantPlotIds,[]);assert.deepEqual(full.waterPlotIds,[]);assert.deepEqual(full.harvestPlotIds,[]);
 assert.match(allotmentBlocker("plant_seed",plots[0],garden),/need seeds/);
 const ready={...garden,inventory:[{kind:"carrot_seeds"},{kind:"watering_can",water_units:1}],inventoryUsed:8};
 const offers=allotmentOffers(ready,plots.map(p=>p.id));
 assert.deepEqual(offers.plantPlotIds,["plot_001"]);assert.deepEqual(offers.waterPlotIds,["plot_002"]);assert.deepEqual(offers.harvestPlotIds,["plot_003"]);
});
test("29 Dec queued empty harvest is discarded without discarding valid travel; valid plant then water remains",()=>{
 const travel={name:"travel_to_object",objectId:"plot_002"},harvest={name:"harvest_crop",plotId:"plot_001"};
 assert.deepEqual(feasibleAllotmentTail(travel,[harvest],garden),[]);
 const plant={name:"plant_seed",plotId:"plot_001"},water={name:"water_plot",plotId:"plot_001"};
 const ready={...garden,inventory:[{kind:"carrot_seeds"},{kind:"watering_can",water_units:1}],inventoryUsed:8};
 assert.deepEqual(feasibleAllotmentTail(plant,[water],ready),[water]);
});
