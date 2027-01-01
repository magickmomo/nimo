import {harvestActions,harvestOffers,harvestBlocker} from "../../src/decision/harvest-capabilities.ts";
const targets=[{id:"tree",kind:"fruit",x:1,y:0,stock:1},{id:"flowers",kind:"flowers",x:0,y:0,stock:2},{id:"empty",kind:"fruit",x:0,y:1,stock:0},{id:"remote",kind:"flowers",x:10,y:10,stock:3}];
const fixture=(name,freeSlots,expected)=>({name,state:{position:{x:0,y:0},freeSlots,targets},targets,scope:targets.map(t=>t.id),expected});
export default {preflight:{actions:harvestActions,fixtures:[
 fixture("one slot permits either harvest",1,{pick_fruit:["tree"],pick_flowers:["flowers"]}),
 fixture("full bag blocks primary harvest",0,{pick_fruit:[],pick_flowers:[]})
],offers:f=>harvestOffers(f.state),blocker:harvestBlocker}};
