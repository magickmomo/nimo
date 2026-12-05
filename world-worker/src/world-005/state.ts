import type {Point} from "../../../shared/world-model/map-layout";
import {key,preparedPlots,start} from "./layout";

export type Crop = "turnip" | "blue-strawberry";
export type Plant = {crop:Crop|"sapling"; plantedAt:number; readyAt:number|null};
export type Tile = {plant:Plant|null};
export const cropMs = 5*60_000;
export const treeMs = 15*60_000;
export const fruitMs = 5*60_000;
export const cap = 250;
export type Turn = {
  id:string; observationVersion:number; appliedVersion:number;
  input:{position:Point; offeredActions:string[]};
  selected:string; outcome:string; applied:boolean; route:Point[]; at:number;
  delta:{coins:number; water:number; expanded:boolean};
};
export type Save = ReturnType<typeof blankSave>;

export function blankSave() {
  return {
    world:"005", version:0, position:{...start}, coins:20, expanded:false,
    seedPackets:["turnip" as Crop], saplings:1, water:2, produce:{turnip:0,"blue-strawberry":0,fruit:0},
    tools:{shovel:false,dibber:false,can:true}, energy:100, fullness:100, fruitAvailableAt:0,
    tiles:Object.fromEntries(preparedPlots.map(p=>[key(p),{plant:null}])) as Record<string,Tile>,
    storedProduce:{turnip:0,"blue-strawberry":0,fruit:0},
    // Reserved namespaces. No bridge to the live databases or memory implementation.
    cognitive:{episodic:[], semantic:[], reflective:[], object:[], historical:[], journal:[], intention:null},
    turns:[] as Turn[],
  };
}

export function plantStage(plant:Plant,now:number) {
  if(plant.readyAt===null) return "needs water";
  if(now>=plant.readyAt) return "mature";
  return now<plant.plantedAt+(plant.readyAt-plant.plantedAt)/2?"seedling":"growing";
}
