import {createGardenMap} from "./garden-map-engine";
import {LIVE_GARDEN_LAYOUT} from "./live-garden-layout";
import type {Point,WorldObject} from "./map-layout";

export const PARCEL_SIZE=16;
export const EXPANDED_SIZE=32;
export const LAND_PRICE=50;
export type LandDirection="east"|"south";
export type LandParcel={direction:LandDirection;acquired_at:string;terrain:"grass";objects:WorldObject[]};
export const parcelOptions=[
 {direction:"east",terrain:"Meadow with stone, shrubs, wildflowers and two soil plots",cost:LAND_PRICE},
 {direction:"south",terrain:"Grassy clearing with shrubs, stone, wildflowers and two soil plots",cost:LAND_PRICE},
] as const;
export function parcelOrigin(direction:LandDirection):Point{
 return direction==="east"?{x:16,y:0}:{x:0,y:16};
}
export function parcelObjects(direction:LandDirection):WorldObject[]{
 const o=parcelOrigin(direction);
 const locations: [WorldObject["kind"],number,number][] = direction==="east"
 ? [["rock",5,4],["shrub",10,9],["plot",7,7],["plot",8,7]]
 : [["shrub",4,5],["rock",11,10],["plot",7,7],["plot",7,8]];
 return locations.map(([kind,x,y],i)=>({id:`land_${direction}_${kind}_${i}`,kind,x:o.x+x,y:o.y+y}));
}
export function ownedTile(p:Point,parcels:readonly LandParcel[]){
 const inside=(o:Point)=>p.x>=o.x&&p.y>=o.y&&p.x<o.x+16&&p.y<o.y+16;
 return inside({x:0,y:0})||parcels.some(parcel=>inside(parcelOrigin(parcel.direction)));
}
export function gardenMapForParcels(parcels:readonly LandParcel[]){
 if(!parcels.length)return createGardenMap(LIVE_GARDEN_LAYOUT);
 return createGardenMap({...LIVE_GARDEN_LAYOUT,size:EXPANDED_SIZE,
  tileExists:p=>ownedTile(p,parcels),objects:[...LIVE_GARDEN_LAYOUT.objects,...parcels.flatMap(p=>p.objects)]});
}
export type GardenMap=ReturnType<typeof gardenMapForParcels>;
