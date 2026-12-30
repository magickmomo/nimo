import type {CapabilityPreflight,ConformsTo} from "./capability-contract";
import {isAllotmentSeed,type AllotmentCrop} from "../../../shared/world-model/allotment-crops.ts";
import {harvestResourceBlocker} from "../../../shared/world-model/interaction-resources.ts";
import type {ActionMenu} from "../action-menu";
import type {DecisionTool} from "../decision-schema";

export const allotmentActions=["plant_seed","water_plot","harvest_crop"] as const;
export type AllotmentAction=typeof allotmentActions[number];
type Plot={id:string;stage:string;crop?:AllotmentCrop;ready?:boolean};
type Garden={inventory:readonly {kind:string;water_units?:number}[];plots:readonly Plot[];capacity:number;inventoryUsed:number};
export const cropReceiptActions={PLANT_SEED_OK:"plant_seed",WATER_PLOT_OK:"water_plot",HARVEST_CROP_OK:"harvest_crop"} as const;
export const heldSeeds=(inventory:Garden["inventory"])=>[...new Set(inventory.map(i=>i.kind).filter(isAllotmentSeed))];
/** A single preflight used for menu projection and planner milestone feasibility.
 * SQL transactions still recheck these constraints atomically on execution.
 * Readiness is not inferred from missing observations. */
export function allotmentBlocker(action:AllotmentAction,plot:Plot,garden:Garden):string|null {
 if(action==="plant_seed"){
  if(plot.stage!=="empty")return "The target plot is occupied.";
  if(!heldSeeds(garden.inventory).length)return "You need seeds in your bag to plant. Seed packets can be bought at the vending machine.";
 }
 if(action==="water_plot"){
  if(plot.stage!=="dry")return plot.stage==="empty"?"The target plot is currently empty.":"The target plot does not need watering.";
  if(!garden.inventory.some(i=>i.kind==="watering_can"&&(i.water_units??0)>0))return "The watering can needs water.";
 }
 if(action==="harvest_crop"){
  if(plot.stage!=="ready"||plot.ready===false)return plot.stage==="empty"?"The target plot is currently empty.":"The target crop is not ready to harvest.";
  if(harvestResourceBlocker(plot.crop??"turnip",garden))return "Bag already full. Free a slot to harvest.";
 }
 return null;
}
export function allotmentOffers(garden:Garden,adjacentIds:readonly string[],executableOnly=true){
 const plots=garden.plots.filter(p=>adjacentIds.includes(p.id));
 const targets=(action:AllotmentAction)=>plots.filter(p=>{
  const blocked=allotmentBlocker(action,p,garden);
  // Legacy diagnostic menu deliberately permitted attempts that explain missing
  // resources. The exact menu presents only executable options. Both use the
  // same state rules and unchanged transactional guards.
  return !blocked||!executableOnly&&(action==="plant_seed"&&p.stage==="empty"&&!heldSeeds(garden.inventory).length||
     action==="harvest_crop"&&p.stage==="ready"&&p.ready!==false&&blocked.startsWith("Bag already full"));
 }).map(p=>p.id);
 return {seedIds:heldSeeds(garden.inventory),plantPlotIds:targets("plant_seed"),waterPlotIds:targets("water_plot"),harvestPlotIds:targets("harvest_crop")};
}
/** All consumers use operation-specific targets, never all adjacent plots.
 * Missing optional fields only support old fixture/legacy menus. */
export function allotmentMenuTargets(menu:ActionMenu,action:AllotmentAction):readonly string[]{
 if(action==="plant_seed")return menu.plantPlotIds??menu.gardenPlotIds;
 if(action==="water_plot")return menu.waterPlotIds??[];
 return menu.harvestPlotIds??menu.gardenPlotIds;
}

/** Optional queue tails must not plan an action whose prerequisites cannot be
 * established by earlier steps. Preserve valid prefix and check again after
 * each real step; never simulate or certify an outcome. */
export function feasibleAllotmentTail(first:DecisionTool|null,tail:readonly DecisionTool[],garden:Garden){
 const prior:DecisionTool[]=first?[first]:[],kept:DecisionTool[]=[];
 for(const step of tail){
  if("plotId" in step&&allotmentActions.some(a=>a===step.name)){
   const plot=garden.plots.find(p=>p.id===step.plotId);
   if(plot){
    const action=step.name as AllotmentAction;
    const blocker=allotmentBlocker(action,plot,garden);
    const earlier=(name:string)=>prior.some(p=>p.name===name&&"plotId" in p&&p.plotId===step.plotId);
    if(blocker){
     // A short queue cannot grow an empty plot into a mature crop.
     if(action==="harvest_crop"&&plot.stage==="empty")break;
     if(action==="plant_seed"&&(!heldSeeds(garden.inventory).length||plot.stage!=="empty"&&!earlier("harvest_crop")))break;
     if(action==="water_plot"&&(plot.stage==="empty"&&!earlier("plant_seed")||
        !garden.inventory.some(i=>i.kind==="watering_can"&&(i.water_units??0)>0)&&!prior.some(p=>p.name==="fill_can")))break;
    }
   }
  }
  kept.push(step);prior.push(step);
 }
 return kept;
}

type AllotmentPreflightContract = ConformsTo<CapabilityPreflight<AllotmentAction,Plot,Garden>,typeof allotmentBlocker>;
