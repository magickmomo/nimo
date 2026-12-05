import type {Point, WorldObject} from "./map-layout";

// Read-only contract for the World 005 portal, deliberately excludes hidden
// seed IDs, private observations, decision traces, and memory stores.
export type GardenSnapshot = {
  world:string; version:number; now:number; size:number;
  position:Point; coins:number; fullness:number; energy:number;
  expansion:Point & {owned:boolean};
  inventory:{seedPackets:number;saplings:number;produce:Record<string,number>;tools:Record<string,boolean>;water:number};
  objects:WorldObject[];
  plots:(Point & {stage:string|null; crop:string|null})[];
  lastRoute:Point[];
};
