import {test} from "node:test";
import assert from "node:assert/strict";
import {allotmentActions,allotmentOffers,allotmentBlocker,feasibleAllotmentTail} from "../../src/decision/allotment-capabilities.ts";

const plots=[
  {id:"empty",stage:"empty",ready:false},
  {id:"dry",stage:"dry",ready:false,crop:"carrot"},
  {id:"ready",stage:"ready",ready:true,crop:"carrot"},
  {id:"growing",stage:"growing",ready:false,crop:"turnip"},
  {id:"remote",stage:"empty",ready:false}
];
const scope=plots.filter(p=>p.id!=="remote").map(p=>p.id);
const state=(inventory,inventoryUsed)=>({plots,inventory,inventoryUsed,capacity:9});
const fixture=(name,garden,expected)=>({name,state:garden,scope,targets:plots,expected});
const seed={kind:"carrot_seeds"},can={kind:"watering_can",water_units:1};
const expected=(plant_seed=[],water_plot=[],harvest_crop=[])=>({plant_seed,water_plot,harvest_crop});

export default {
  preflight:{
    actions:allotmentActions,
    fixtures:[
      fixture("full bag without seeds or water",state([],9),expected()),
      fixture("held resources and room",state([seed,can],8),expected(["empty"],["dry"],["ready"])),
      fixture("spent water and full bag",state([seed,{...can,water_units:0}],9),expected(["empty"])),
      fixture("missing seed with free bag",state([can],1),expected([],["dry"],["ready"]))
    ],
    offers:({scope,state})=>{
      const o=allotmentOffers(state,scope);
      return {plant_seed:o.plantPlotIds,water_plot:o.waterPlotIds,harvest_crop:o.harvestPlotIds};
    },
    blocker:allotmentBlocker
  },
  extra(){
  test("allotment: changed conditions invalidate stale harvest, not valid dependency",()=>{
    const garden=state([seed,can],2);
    const travel={name:"travel_to_object",objectId:"empty"};
    assert.deepEqual(feasibleAllotmentTail(travel,[{name:"harvest_crop",plotId:"empty"}],garden),[]);
    const plant={name:"plant_seed",plotId:"empty"},water={name:"water_plot",plotId:"empty"};
    assert.deepEqual(feasibleAllotmentTail(plant,[water],garden),[water]);
    const changed={...garden,plots:plots.map(p=>p.id==="ready"?{...p,stage:"empty",ready:false}:p)};
    assert.ok(allotmentOffers(garden,scope).harvestPlotIds.includes("ready"));
    assert.ok(!allotmentOffers(changed,scope).harvestPlotIds.includes("ready"));
  });
  }
};
