import type {Point, WorldObject} from "./map-layout";

// Read-only contract for the World 005 portal, deliberately excludes hidden
// seed IDs, private observations, decision traces, and memory stores.
export type GardenSnapshot = {
  world:string; version:number; now:number; size:number;
  position:Point; coins:number; fullness:number; energy:number;
  expansion:Point & {owned:boolean};
  inventory:{seedPackets:number;saplings:number;produce:Record<string,number>;tools:Record<string,boolean>;water:number};
  objects:(WorldObject & {footprint?:{width:number;height:number}})[];
  plots:(Point & {stage:string|null; crop:string|null})[];
  lastRoute:Point[];
};


// Relative to the inner zero-based garden, the unowned rim occupies -1 and size.
export function gardenBorder(size:number):Point[] {
  const tiles:Point[]=[];
  for(let x=-1;x<=size;x++) tiles.push({x,y:-1},{x,y:size});
  for(let y=0;y<size;y++) tiles.push({x:-1,y},{x:size,y});
  return tiles;
}
