import {nurseryActions,nurseryOffers,nurseryBlocker,matchesNurseryReceipt} from "../../src/decision/nursery-capabilities.ts";
const pot={id:"g:1",stage:"empty",position:null,soil:false,species:null,seedId:null,plantedAt:null,wateredAt:null,readyAt:null};
const seed={id:"g:2",kind:"amber_tree_seed",waterUnits:0};
const carried=[seed,{id:"g:3",kind:"trowel",waterUnits:0},{id:"g:4",kind:"watering_can",waterUnits:1}];
const targets=[{id:pot.id,potId:pot.id,seedId:seed.id}];
const state={position:{x:1,y:1},pots:[pot],carried,emptyPlotIds:["plot_001"]};
export default {preflight:{actions:nurseryActions,fixtures:[
 {name:"empty pot",state,scope:["g:1"],targets:[targets[0]],expected:{fill_pot:["g:1"],plant_pot_seed:[],water_pot:[]}},
 {name:"soil ready for exact seed",state:{...state,pots:[{...pot,stage:"soil",soil:true}]},scope:["g:1"],targets,expected:{fill_pot:[],plant_pot_seed:["g:1"],water_pot:[]}},
 {name:"dry planted pot",state:{...state,pots:[{...pot,stage:"dry",species:"amber"}]},scope:["g:1"],targets:[targets[0]],expected:{fill_pot:[],plant_pot_seed:[],water_pot:["g:1"]}},
 {name:"growing pot no repeat water",state:{...state,pots:[{...pot,stage:"growing",species:"amber"}]},scope:["g:1"],targets:[targets[0]],expected:{fill_pot:[],plant_pot_seed:[],water_pot:[]}},
 ],offers:f=>Object.fromEntries(Object.entries(nurseryOffers(f.state)).map(([a,v])=>[a,[...new Set(v.map(t=>t.potId))]])),blocker:(action,target,o)=>nurseryBlocker(action,target,o)},
 evidence:{match:matchesNurseryReceipt,cases:[
 {name:"committed exact pot",requirement:{action:"POT_SEED_PLANTED",contains:"g:1/g:2/amber"},receipt:{kind:"tool",action:"POT_SEED_PLANTED",content:"Planted pot g:1 with amber seed g:2."},context:{},expected:true},
 {name:"wrong pot",requirement:{action:"POT_SEED_PLANTED",contains:"g:2/g:2/amber"},receipt:{kind:"tool",action:"POT_SEED_PLANTED",content:"Planted pot g:1 with amber seed g:2."},context:{},expected:false}]}}
