import type {Point} from "../../../shared/world-model/map-layout";
import {expansion,key,mapRevision,ownedSize,preparedPlots,same,staticOccupied,start} from "./layout";
import {blankSave,type Save,type Tile} from "./state";

type StoredSave=Omit<Save,"layoutRevision"|"layoutChangedAtVersion"> & Partial<Pick<Save,"layoutRevision"|"layoutChangedAtVersion">>;
const legacyPlots=["1,2","1,3","2,3","3,3"];
const revision2Plots=["3,3","4,3","3,4","4,4"];
const toPoint=(k:string):Point=>{const [x,y]=k.split(",").map(Number);return {x,y};};

export function loadGardenSave(previous:StoredSave|undefined):Save {
  if(!previous) return blankSave();
  if(previous.layoutRevision===mapRevision) return previous as Save;
  const priorPlots=previous.layoutRevision===3?preparedPlots.map(key):previous.layoutRevision===2?revision2Plots:legacyPlots;
  const tiles:Record<string,Tile>={};
  for(const [i,site] of preparedPlots.entries()) tiles[key(site)]=previous.tiles[priorPlots[i]]??{plant:null};
  const grass=Array.from({length:ownedSize*ownedSize},(_,i)=>({x:i%ownedSize,y:Math.floor(i/ownedSize)}));
  if(previous.expanded) grass.push(expansion);
  // Keep existing soil and trees, shifting only when a new object or plot overlaps.
  for(const [old,tile] of Object.entries(previous.tiles)){
    if(priorPlots.includes(old)) continue;
    const here=toPoint(old);
    const mapped=(previous.layoutRevision??0)<2&&old==="4,4"&&tile.plant?.crop==="sapling"?{x:0,y:3}:here;
    const canUse=(p:Point)=>!staticOccupied(p)&&!same(p,start)&&!Object.hasOwn(tiles,key(p));
    const target=canUse(mapped)?mapped:grass.find(canUse);
    if(target) tiles[key(target)]=tile;
    else if(tile.plant) throw Error("World 005 layout cannot safely move an existing plant");
  }
  const position=staticOccupied(previous.position)||tiles[key(previous.position)]?.plant?.crop==="sapling"
    ? {...start}:previous.position;
  return {...previous,tiles,position,layoutRevision:mapRevision,layoutChangedAtVersion:previous.version};
}
