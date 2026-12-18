import { displayPoint, modelPerception, WORLD_SIZE, shortestPath, objectAt, isWalkable, type Point } from "../../shared/world-model/world-map";
import type { ExperienceEvent } from "./memory";
import type {visibleFlowerPatches} from "./wildflowers";

export type NavigationPerception=ReturnType<typeof modelPerception> & {wildflowers?:ReturnType<typeof visibleFlowerPatches>};

export class JourneyError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function travelDestination(x: number, y: number) {
  if (![x, y].every(n => Number.isInteger(n) && n >= 1 && n <= WORLD_SIZE)) {
    throw new JourneyError("invalid_coordinates");
  }
  return {x:x-1,y:y-1};
}

/** A visible landmark's footprint isn't a standing tile. Approach that
 * same landmark, never infer a target for an unseen or unreachable tile. */
export function resolveCoordinateTravel(from:Point,x:number,y:number,perception:ReturnType<typeof modelPerception>){
  const requested=travelDestination(x,y);
  if(isWalkable(requested))return {to:requested,objectId:null};
  const object=objectAt(requested);
  if(!object||!perception.visibleObjects.some(o=>o.id===object.id))throw new JourneyError("blocked_destination");
  return {to:objectTravelDestination(from,object.id,perception),objectId:object.id};
}

export function navigationContext(
  perception: ReturnType<typeof modelPerception>,
  seen: {x:number;y:number}[],
  objects: {id:string;x:number;y:number}[],
  history: ExperienceEvent[],
) {
  const observed = new Set(seen.map(p => `${p.x},${p.y}`));
  const knownObjects = objects.filter(o => observed.has(`${o.x},${o.y}`)).map(o => {
    const position = displayPoint(o);
    const access = perception.visibleTiles
      .filter(t => !t.object && Math.abs(t.x-position.x)+Math.abs(t.y-position.y)===1)
      .map(({x,y})=>[x,y]);
    return {id:o.id,position,visibleAdjacentWalkable:access};
  });
  const tiles = perception.visibleTiles;
  const first = tiles[0];
  const width = tiles.filter(t=>t.y===first.y).length;
  const rows: string[] = [];
  for(let i=0;i<tiles.length;i+=width) {
    rows.push(tiles.slice(i,i+width).map(t=>t.object ? "#" : ".").join(""));
  }
  return {
    coordinateRule:"One-based 1–16. East increases x, south increases y. Travel to walkable tiles. Interact with objects from adjacent tiles.",
    visibleTerrain:{origin:{x:first.x,y:first.y},legend:". walkable, # blocked",rows},
    knownObjects,
    recentFailures:history.filter(e=>e.action==="TRAVEL_ERROR").slice(0,4).map(e=>e.content.slice(0,250)),
  };
}

export function objectTravelDestination(from:Point,id:string,perception:NavigationPerception):Point {
 // Ground-cover is walkable. Its verified visible patch (not its ID spelling)
 // supplies the destination; picking is possible on or next to it.
 const flower=perception.wildflowers?.find(p=>p.id===id);
 if(flower){
  const to=travelDestination(flower.x,flower.y);
  if(!isWalkable(to)||!shortestPath(from,to))throw new JourneyError("unreachable_object");
  return to;
 }
 if(!perception.visibleObjects.some(o=>o.id===id))throw new JourneyError("object_not_visible");
 const candidates:Point[][]=[];
 for(let y=0;y<WORLD_SIZE;y++)for(let x=0;x<WORLD_SIZE;x++){
  const p={x,y}; if(!isWalkable(p))continue;
  if(![[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>objectAt({x:x+dx,y:y+dy})?.id===id))continue;
  const route=shortestPath(from,p); if(route)candidates.push(route);
 }
 candidates.sort((a,b)=>a.length-b.length);
 const route=candidates[0]; if(!route)throw new JourneyError("unreachable_object");
 return route[route.length-1];
}

/** A small observed window for coordinate travel, without exposing the whole map. */
export function localNavigationContext(navigation:ReturnType<typeof navigationContext>,position:Point){
  const {origin,rows,legend}=navigation.visibleTerrain;
  const left=Math.max(0,position.x-origin.x-2), top=Math.max(0,position.y-origin.y-2);
  const right=Math.min(rows[0].length,position.x-origin.x+3), bottom=Math.min(rows.length,position.y-origin.y+3);
  return {localTerrain:{origin:{x:origin.x+left,y:origin.y+top},legend,rows:rows.slice(top,bottom).map(row=>row.slice(left,right))},recentFailures:navigation.recentFailures};
}
