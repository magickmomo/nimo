import {isItemKind,isPhysicalItem,itemDefinition,type ItemKind} from "./item-registry.ts";
import type {Point} from "./world-map";

/** Stable instance references across existing inventory tables and ground moves. */
const prefixes={world_food_inventory:"f",garden_inventory:"g",wildflower_inventory:"w"} as const;
export type LegacyItemSource=keyof typeof prefixes;
export type PhysicalItem={id:string;kind:ItemKind;waterUnits:number};
export type GroundItem=PhysicalItem&Point;
export const physicalItemId=(source:LegacyItemSource,id:number)=>prefixes[source]+":"+id;
export const validPhysicalItemId=(id:unknown):id is string=>typeof id==="string"&&/^(?:f|g|w):[1-9]\d{0,14}$/.test(id);
export function physicalItemSource(kind:ItemKind):LegacyItemSource|null{
 const source=itemDefinition(kind).source;
 return isPhysicalItem(kind)&&source&&Object.hasOwn(prefixes,source)?source as LegacyItemSource:null;
}
export const groundReach=(position:Point,item:Point)=>Math.abs(position.x-item.x)+Math.abs(position.y-item.y)<=1;

export function carriedPhysicalItems(food:readonly {id:number;fruit:string}[],garden:readonly {id:number;kind:string;water_units:number}[],flowers:readonly {id:number;kind:string}[]):PhysicalItem[]{
 return [
   ...food.flatMap(i=>isItemKind(i.fruit)?[{id:physicalItemId("world_food_inventory",i.id),kind:i.fruit,waterUnits:0}]:[]),
   ...garden.flatMap(i=>isItemKind(i.kind)?[{id:physicalItemId("garden_inventory",i.id),kind:i.kind,waterUnits:i.water_units}]:[]),
   ...flowers.flatMap(i=>isItemKind(i.kind)?[{id:physicalItemId("wildflower_inventory",i.id),kind:i.kind,waterUnits:0}]:[]),
 ];
}
