import {createGardenMap} from "../../../shared/world-model/garden-map-engine";
import type {Point, WorldObject} from "../../../shared/world-model/map-layout";

export const ownedSize = 6;
export const expansion = {x:6,y:2};
export const saplingSites = [{x:2,y:2},{x:4,y:4}];
export const preparedPlots = [{x:1,y:2},{x:1,y:3},{x:2,y:3},{x:3,y:3}];
export const start = {x:0,y:0};
export const objects: WorldObject[] = [
  {id:"shop",kind:"store",x:1,y:0},
  {id:"well",kind:"well",x:0,y:2},
  {id:"bench",kind:"garden_nook",x:4,y:0},
  {id:"fruit-tree",kind:"tree",x:5,y:5},
  {id:"chest",kind:"machine",x:0,y:5},
];
export const key = (p:Point) => `${p.x},${p.y}`;
export const same = (a:Point,b:Point) => a.x===b.x && a.y===b.y;
export const distance = (a:Point,b:Point) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
export const owned = (p:Point, expanded:boolean) =>
  [p.x,p.y].every(Number.isSafeInteger) && p.x>=0 && p.y>=0 &&
  (p.x<ownedSize && p.y<ownedSize || expanded && same(p,expansion));

export function previewMap(expanded:boolean, trees:Point[]) {
  const blocked: WorldObject[] = [];
  for(let y=0;y<=ownedSize;y++) for(let x=0;x<=ownedSize;x++)
    if(!owned({x,y},expanded)) blocked.push({id:`boundary-${x}-${y}`,kind:"rock",x,y});
  return createGardenMap({size:ownedSize+1,startPosition:start,perceptionRadius:2,
    objects:[...objects,...blocked,...trees.map(p=>({...p,id:`sapling-${key(p)}`,kind:"tree" as const}))]});
}
