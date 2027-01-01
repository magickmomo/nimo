import {groundReach,validPhysicalItemId,physicalItemId,physicalItemSource,type GroundItem,type PhysicalItem} from "../../../shared/world-model/physical-items.ts";
import {itemDefinition,isItemKind} from "../../../shared/world-model/item-registry.ts";
import type {Point} from "../../../shared/world-model/world-map";
import type {CapabilityPreflight,ConformsTo,CapabilityEvidenceMatcher} from "./capability-contract";
export const physicalItemActions=["drop_item","pick_up_item"] as const;
export type PhysicalItemAction=typeof physicalItemActions[number];
export type PhysicalObservation={position:Point;canDrop:boolean;canPlacePot?:boolean;carried:readonly PhysicalItem[];ground:readonly GroundItem[];inventoryUsed:number;capacity:number};
export function physicalItemBlocker(action:PhysicalItemAction,id:string,o:PhysicalObservation):string|null{
 if(!validPhysicalItemId(id))return "Invalid item ID";
 if(action==="drop_item"){
  const item=o.carried.find(i=>i.id===id);
  if(!item)return "Item is no longer carried";
  if(item.kind==="plant_pot"&&!o.canPlacePot)return "Place the pot on an empty walkable tile";
  return o.canDrop?null:"No accessible ground here";
 }
 const item=o.ground.find(i=>i.id===id);
 if(!item)return "Item is not on the observed ground";
 if(!groundReach(o.position,item))return "Stand on or next to the item";
 return o.inventoryUsed+itemDefinition(item.kind).slotCost>o.capacity?"Bag is full":null;
}
type _Preflight=ConformsTo<CapabilityPreflight<PhysicalItemAction,string,PhysicalObservation>,typeof physicalItemBlocker>;
export function physicalItemOffers(o:PhysicalObservation){
 return {drop_item:o.carried.filter(i=>!physicalItemBlocker("drop_item",i.id,o)).map(i=>i.id),
  pick_up_item:o.ground.filter(i=>!physicalItemBlocker("pick_up_item",i.id,o)).map(i=>i.id)};
}
export const physicalItemEvent=(action:PhysicalItemAction)=>action==="drop_item"?"ITEM_DROPPED":"ITEM_PICKED_UP";
export function physicalItemReceipt(action:PhysicalItemAction,item:GroundItem){
 return (action==="drop_item"?"Dropped ":"Picked up ")+item.id+" ("+item.kind+") "+(action==="drop_item"?"at ":"from ")+"("+(item.x+1)+", "+(item.y+1)+").";
}
type Requirement={action:string;contains?:string|null};
export const validPhysicalRequirement=(r:Requirement)=>!["ITEM_DROPPED","ITEM_PICKED_UP"].includes(r.action)||validPhysicalItemId(r.contains);
type Receipt={kind:string;action:string|null;content:string};
export function matchesPhysicalItemReceipt(requirement:Requirement,event:Receipt){
 if(event.kind!=="tool"||event.action!==requirement.action)return false;
 const match=/^(Dropped|Picked up) ([fgw]:[1-9]\d{0,14}) \(([a-z_]+)\) (at|from) \((\d+), (\d+)\)\.$/.exec(event.content);
 if(!match||!isItemKind(match[3])||!physicalItemSource(match[3])||physicalItemId(physicalItemSource(match[3])!,Number(match[2].slice(2)))!==match[2]||Number(match[5])<1||Number(match[5])>16||Number(match[6])<1||Number(match[6])>16)return false;
 if(event.action==="ITEM_DROPPED"?(match[1]!=="Dropped"||match[4]!=="at"):event.action==="ITEM_PICKED_UP"?(match[1]!=="Picked up"||match[4]!=="from"):true)return false;
 return requirement.contains===match[2];
}
type _Evidence=ConformsTo<CapabilityEvidenceMatcher<Requirement,Receipt,unknown>,typeof matchesPhysicalItemReceipt>;
