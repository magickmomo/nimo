import {physicalItemActions,physicalItemOffers,physicalItemBlocker,matchesPhysicalItemReceipt,physicalItemReceipt} from "../../src/decision/physical-item-capabilities.ts";
const held={id:"g:1",kind:"watering_can",waterUnits:2};
const nearby={id:"w:9",kind:"flower_seed",waterUnits:0,x:2,y:2};
const remote={id:"f:7",kind:"blue",waterUnits:0,x:10,y:10};
const targets=[held,nearby,remote];
const fixture=(name,used,expected)=>({name,state:{position:{x:2,y:1},canDrop:true,carried:[held],ground:[nearby,remote],inventoryUsed:used,capacity:9},scope:targets.map(t=>t.id),targets,expected});
const receipt={kind:"tool",action:"ITEM_PICKED_UP",content:physicalItemReceipt("pick_up_item",nearby)};
export default {
 preflight:{actions:physicalItemActions,fixtures:[
  fixture("nearby item and one slot",8,{drop_item:[held.id],pick_up_item:[nearby.id]}),
  fixture("full bag still allows drop",9,{drop_item:[held.id],pick_up_item:[]}),
 ],offers:f=>physicalItemOffers(f.state),blocker:(action,target,state)=>physicalItemBlocker(action,target.id,state)},
 evidence:{match:matchesPhysicalItemReceipt,cases:[
  {name:"exact pickup",requirement:{action:"ITEM_PICKED_UP",contains:"w:9"},receipt,context:{},expected:true},
  {name:"wrong item",requirement:{action:"ITEM_PICKED_UP",contains:"w:90"},receipt,context:{},expected:false},
  {name:"failed receipt",requirement:{action:"ITEM_PICKED_UP",contains:"w:9"},receipt:{...receipt,action:"ITEM_FAILED"},context:{},expected:false},
  {name:"thought is not proof",requirement:{action:"ITEM_PICKED_UP",contains:"w:9"},receipt:{...receipt,kind:"thought"},context:{},expected:false},
 ]}
};
