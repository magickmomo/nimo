import type {Point} from "../../../shared/world-model/map-layout";
import {distance,key,owned,preparedPlots,same,saplingSites,start,staticOccupied} from "./layout";
import {growthTime,requireThat} from "./economy";
import {plantStage,treeMs,type Save} from "./state";

export const starterHole = (p:Point) => preparedPlots.some(plot=>same(plot,p));

export function garden(state:Save,name:string,p:Point,now:number) {
  requireThat(owned(p,state.expanded), "That tile isn't owned");
  requireThat(distance(state.position,p)===1,"Stand beside the target first");
  requireThat(!staticOccupied(p)&&!same(p,start),"This tile is occupied or reserved");
  const tile=state.tiles[key(p)];
  if(name==="prepare"){
    requireThat(state.tools.shovel&&!tile,"Preparing new soil requires a shovel and grass");
    state.tiles[key(p)]={plant:null};
    return "Prepared soil";
  }
  if(name==="sapling"){
    requireThat(state.saplings&&saplingSites.some(site=>same(site,p))&&!tile,"No sapling or unsuitable site");
    state.saplings--;
    state.tiles[key(p)]={plant:{crop:"sapling",plantedAt:now,readyAt:now+treeMs}};
    return "Planted a sapling";
  }
  requireThat(tile,"Prepare this soil first");
  if(name==="plant"){
    requireThat(state.seedPackets.length&&!tile.plant&&(starterHole(p)||state.tools.dibber),"Needs a seed, empty soil and a planting hole");
    const crop=state.seedPackets.shift()!;
    tile.plant={crop,plantedAt:now,readyAt:null};
    return "Planted a seed packet";
  }
  const plant=tile.plant;
  requireThat(plant,"There is nothing growing here");
  if(name==="remove"){
    requireThat(state.tools.shovel,"Removing plants requires a shovel");
    if(plant.crop==="sapling") delete state.tiles[key(p)];
    else tile.plant=null;
    return "Removed plant";
  }
  requireThat(plant.crop!=="sapling","That is a growing tree, not a crop");
  if(name==="water"){
    requireThat(state.tools.can&&state.water>0&&plant.readyAt===null,"Needs a filled can and an unwatered crop");
    state.water--;
    plant.plantedAt=now;
    plant.readyAt=now+growthTime(plant.crop);
    return "Watered crop";
  }
  requireThat(plantStage(plant,now)==="mature","Crop isn't ready");
  if(name==="collect"){
    requireThat(state.seedPackets.length<9,"Seed inventory is full");
    state.seedPackets.push(plant.crop);
  } else {
    requireThat(state.produce[plant.crop]<9,"Produce inventory is full");
    state.produce[plant.crop]++;
  }
  tile.plant=null;
  return name==="collect" ? `Collected seed from ${plant.crop}` : `Harvested ${plant.crop}`;
}
