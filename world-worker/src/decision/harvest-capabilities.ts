import {groundReach} from "../../../shared/world-model/physical-items.ts";
import type {Point} from "../../../shared/world-model/world-map";
import type {CapabilityPreflight,ConformsTo} from "./capability-contract";
export const harvestActions=["pick_fruit","pick_flowers"] as const;
export type HarvestAction=typeof harvestActions[number];
export type HarvestTarget={id:string;kind:"fruit"|"flowers";x:number;y:number;stock:number|null};
export type HarvestObservation={position:Point;freeSlots:number;targets:readonly HarvestTarget[]};
export function harvestBlocker(action:HarvestAction,target:HarvestTarget,o:HarvestObservation){
 const t=o.targets.find(i=>i.id===target.id&&i.kind===target.kind);
 if(!t||t.kind!==(action==="pick_fruit"?"fruit":"flowers"))return "Harvest target unavailable";
 const distance=Math.abs(o.position.x-t.x)+Math.abs(o.position.y-t.y);
 if(action==="pick_fruit"?distance!==1:!groundReach(o.position,t))return "Stand adjacent to the plant";
 if(t.stock===null||t.stock<=0)return "No observed available harvest";
 if(o.freeSlots<1)return "Bag full; free one slot to harvest";
 return null;
}
type _Preflight=ConformsTo<CapabilityPreflight<HarvestAction,HarvestTarget,HarvestObservation>,typeof harvestBlocker>;
export function harvestOffers(o:HarvestObservation){
 return Object.fromEntries(harvestActions.map(action=>[action,o.targets.filter(t=>!harvestBlocker(action,t,o)).map(t=>t.id)])) as Record<HarvestAction,string[]>;
}
