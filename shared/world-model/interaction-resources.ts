import { ALLOTMENT_CROPS, type AllotmentCrop } from "./allotment-crops.ts";
import { itemDefinition, type ItemKind } from "./item-registry.ts";

type Bag = { inventoryUsed:number; capacity:number };
export type ResourceBlocker = { reason:"insufficient_coins"|"bag_full"; missing:number };

/** Pure preflight for the action menu and the executor. Neither changes state. */
function checkResources(cost:{coins:number;slots:number},coins:number,bag?:Bag):ResourceBlocker|null {
  if(cost.coins>coins)return {reason:"insufficient_coins",missing:cost.coins-coins};
  if(cost.slots>0&&bag&&bag.inventoryUsed+cost.slots>bag.capacity)
    return {reason:"bag_full",missing:bag.inventoryUsed+cost.slots-bag.capacity};
  return null;
}
export const harvestSlots=(crop:AllotmentCrop)=>itemDefinition(ALLOTMENT_CROPS[crop].produce).slotCost;
export const harvestResourceBlocker=(crop:AllotmentCrop,bag:Bag)=>checkResources({coins:0,slots:harvestSlots(crop)},0,bag);
export const purchaseCost=(item:ItemKind)=>{
  const d=itemDefinition(item);
  return d.buyPrice===null?null:{coins:d.buyPrice,slots:d.slotCost};
};
export const purchaseResourceBlocker=(item:ItemKind,coins:number,bag?:Bag)=>{
  const cost=purchaseCost(item);
  return cost?checkResources(cost,coins,bag):null;
};
export const describeResourceBlocker=({reason,missing}:ResourceBlocker)=>reason==="bag_full"
  ?`Bag full. Free ${missing} slot${missing===1?"":"s"}.`
  :`Need ${missing} more coin${missing===1?"":"s"}.`;
