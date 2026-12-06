import type {GardenSnapshot} from "../../../shared/world-model/world-005-view";
import {distance,distanceToObject,expansion,key,objects,owned,ownedSize,previewMap,same,saplingSites,start,staticOccupied} from "./layout";
import {starterHole} from "./gardening";
import {landPrice,prices,salePrice} from "./economy";
import {currentFullness,plantStage,type Save} from "./state";

export function positioned(state:Save) {
  return previewMap(state.expanded,Object.entries(state.tiles)
    .filter(([,tile])=>tile.plant?.crop==="sapling").map(([k])=>{
      const [x,y]=k.split(",").map(Number); return {x,y};
    }));
}
export function snapshot(state:Save,now:number):GardenSnapshot {
  const plots=Object.entries(state.tiles).map(([k,tile])=>{
    const [x,y]=k.split(",").map(Number);
    const plant=tile.plant;
    const stage=plant&&plantStage(plant,now);
    return {x,y,stage,crop:plant&&(plant.crop==="sapling"||stage==="mature")?plant.crop:null};
  });
  return {
    world:state.world, version:state.version, now, position:state.position, size:ownedSize,
    coins:state.coins, fullness:Math.round(currentFullness(state,now)), energy:state.energy, expansion:{...expansion,owned:state.expanded},
    inventory:{seedPackets:state.seedPackets.length,saplings:state.saplings,produce:state.produce,tools:state.tools,water:state.water},
    objects, plots, lastRoute:state.version>state.layoutChangedAtVersion? state.turns.at(-1)?.route??[] : [],
  };
}
export function observe(state:Save,now:number) {
  const {lastRoute:_,...view}=snapshot(state,now);
  const visible=positioned(state).visibleTiles(state.position).filter(p=>owned(p,state.expanded));
  const keys=new Set(visible.map(key));
  const near=(id:string)=>objects.some(o=>o.id===id && distanceToObject(state.position,o)===1);
  const reach=view.plots.filter(p=>distance(p,state.position)===1);
  const actions=[
    "walk","wait",...(objects.some(o=>distanceToObject(state.position,o)===1)?["inspect"]:[]),
    ...(near("bench")?["rest"]:[]), ...(near("fruit-tree")&&now>=state.fruitAvailableAt?["pick"]:[]),
    ...(near("well")&&state.tools.can&&state.water<2?["refill"]:[]),
    ...(near("shop")?["buy",...(Object.values(state.produce).some(Boolean)?["sell"]:[]),...(!state.seedPackets.length&&state.coins<2&&!Object.values(state.tiles).some(t=>t.plant&&t.plant.crop!=="sapling")?["recover"]:[])]:[]),
    ...(near("chest")?[...(Object.values(state.produce).some(Boolean)?["store"]:[]),...(Object.values(state.storedProduce).some(Boolean)?["take"]:[])]:[]), ...(Object.values(state.produce).some(Boolean)?["eat"]:[]),
    ...(state.tools.shovel?[
      ...(visible.some(p=>distance(p,state.position)===1&&!same(p,start)&&!state.tiles[key(p)]&&!staticOccupied(p))?["prepare"]:[]),
      ...(reach.some(p=>p.stage)?["remove"]:[]),
    ]:[]),
    ...(state.seedPackets.length&&reach.some(p=>p.stage===null)&&(state.tools.dibber||reach.some(p=>p.stage===null&&starterHole(p)))?["plant"]:[]),
    ...(state.tools.can&&state.water&&reach.some(p=>p.stage==="needs water")?["water"]:[]),
    ...(reach.some(p=>p.stage==="mature"&&p.crop!=="sapling")?["harvest","collect"]:[]),
    ...(state.saplings&&saplingSites.some(p=>distance(p,state.position)===1&&!state.tiles[key(p)])?["sapling"]:[]),
    ...(!state.expanded&&distance(expansion,state.position)===1&&state.coins>=landPrice?["unlock"]:[]),
  ];
  return {...view,visible,objects:view.objects.filter(o=>visible.some(p=>distanceToObject(p,o)===0)),
    plots:view.plots.filter(p=>keys.has(key(p))), actions,
    shop:near("shop")?{prices,salePrice}:null,
    chest:near("chest")?state.storedProduce:null,
    landOffer:distance(expansion,state.position)===1&&!state.expanded?{target:expansion,price:landPrice}:null,
  };
}
