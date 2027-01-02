import {treeSpeciesForSeed,type PlantContainer} from "../../../shared/world-model/plant-species.ts";
import {groundReach,validPhysicalItemId,type PhysicalItem} from "../../../shared/world-model/physical-items.ts";
import type {Point} from "../../../shared/world-model/world-map";
import type {CapabilityPreflight,ConformsTo} from "./capability-contract";
export const nurseryActions=["fill_pot","plant_pot_seed","water_pot"] as const;
export type NurseryAction=typeof nurseryActions[number];
export type NurseryTarget={potId:string;seedId?:string;species?:string};
export type NurseryObservation={position:Point;pots:readonly PlantContainer[];carried:readonly PhysicalItem[];emptyPlotIds:readonly string[]};
export function nurseryBlocker(action:NurseryAction,target:NurseryTarget,o:NurseryObservation):string|null{
 if(!validPhysicalItemId(target.potId))return "Invalid pot ID";
 const pot=o.pots.find(p=>p.id===target.potId);
 if(!pot)return "Pot not observed";
 if(pot.position&&!groundReach(o.position,pot.position))return "Stand on or beside the pot";
 if(action==="fill_pot"){
  if(pot.stage!=="empty")return "Pot already contains soil";
  if(!o.carried.some(i=>i.kind==="trowel"))return "Carry a trowel from the General Store";
  return o.emptyPlotIds.length?null:"Stand beside an empty allotment plot";
 }
 if(action==="plant_pot_seed"){
  if(pot.stage!=="soil")return "Pot must contain soil and no plant";
  const seed=o.carried.find(i=>i.id===target.seedId);
  return seed&&treeSpeciesForSeed(seed.kind)&&(!target.species||target.species===treeSpeciesForSeed(seed.kind))?null:"Carry the exact compatible tree seed";
 }
 if(target.species&&pot.species!==target.species)return "Pot species differs from the intended plant";
 if(pot.stage!=="dry")return pot.stage==="growing"||pot.stage==="sapling"?"Already watered; growth uses elapsed time":"Plant a seed first";
 return o.carried.some(i=>i.kind==="watering_can"&&i.waterUnits>0)?null:"Carry a watering can with water";
}
type _Preflight=ConformsTo<CapabilityPreflight<NurseryAction,NurseryTarget,NurseryObservation>,typeof nurseryBlocker>;
export function nurseryOffers(o:NurseryObservation){
 return Object.fromEntries(nurseryActions.map(action=>[action,o.pots.flatMap(p=>{
  const targets:NurseryTarget[]=action==="plant_pot_seed"?o.carried.filter(i=>treeSpeciesForSeed(i.kind)).map(i=>({potId:p.id,seedId:i.id})):[{potId:p.id}];
  return targets.filter(target=>!nurseryBlocker(action,target,o));
 })])) as Record<NurseryAction,NurseryTarget[]>;
}
export const nurseryEvent=(action:NurseryAction)=>({fill_pot:"POT_SOIL_FILLED",plant_pot_seed:"POT_SEED_PLANTED",water_pot:"POT_WATERED"})[action];
export const nurseryEventAction=(event:string)=>nurseryActions.find(a=>nurseryEvent(a)===event);
/** A planting proof names the pot, exact seed and parent species. Watering
 * proof identifies pot and species. Unlike an intention, a receipt binds facts. */
export function nurseryRequirementTarget(action:string,contains?:string|null):NurseryTarget|null{
 const match=/^(g:[1-9]\d*)(?:\/(g:[1-9]\d*))?(?:\/(amber|blue|red))?$/.exec(contains??"");
 if(!match)return null;
 if(action==="POT_SEED_PLANTED"&&(!match[2]||!match[3]))return null;
 if(action==="POT_WATERED"&&(match[2]||!match[3]))return null;
 if(action==="POT_SOIL_FILLED"&&(match[2]||match[3]))return null;
 return {potId:match[1],...(match[2]?{seedId:match[2]}:{}),...(match[3]?{species:match[3]}:{})};
}
export function matchesNurseryReceipt(requirement:{action:string;contains?:string|null},event:{kind:string;action:string|null;content:string}){
 if(event.kind!=="tool"||event.action!==requirement.action||!nurseryEventAction(requirement.action)||!nurseryRequirementTarget(requirement.action,requirement.contains))return false;
 const match=/^(Filled|Planted|Watered) pot (g:[1-9]\d*) (?:with soil from (plot_\d+)|with (amber|blue|red) seed (g:[1-9]\d*)|for (amber|blue|red); ready at (\d+))\.$/.exec(event.content);
 if(!match)return false;
 const identity=event.action==="POT_SOIL_FILLED"&&match[1]==="Filled"&&match[3]?match[2]:
  event.action==="POT_SEED_PLANTED"&&match[1]==="Planted"&&match[4]?match[2]+"/"+match[5]+"/"+match[4]:
  event.action==="POT_WATERED"&&match[1]==="Watered"&&match[6]?match[2]+"/"+match[6]:null;
 return identity!==null&&requirement.contains===identity;
}
