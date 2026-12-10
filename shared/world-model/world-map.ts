// Compatibility facade for the current live garden. New worlds instantiate their own map.
import { createGardenMap } from "./garden-map-engine";
import { LIVE_GARDEN_LAYOUT } from "./live-garden-layout";
import type { Point } from "./map-layout";

export type { Direction, GardenLayout, ObjectFootprint, Point, SceneryKind, WorldObject } from "./map-layout";
export { createGardenMap, destination, directionOf, displayPoint, inspectedDescription, observableProperties } from "./garden-map-engine";

const map = createGardenMap(LIVE_GARDEN_LAYOUT);
export const WORLD_SIZE = LIVE_GARDEN_LAYOUT.size;
export const WORLD_OBJECTS = map.objects;
export const START_POSITION: Point = { ...LIVE_GARDEN_LAYOUT.startPosition };
export const PERCEPTION_RADIUS = LIVE_GARDEN_LAYOUT.perceptionRadius;
export const ORACLE_INTERACTION_RADIUS = LIVE_GARDEN_LAYOUT.oracle.interactionRadius;
export const {
  inBounds, objectById, objectAt, isWalkable, visibleTiles, perceive, shortestPath, modelPerception,
  distanceToOracleFootprint, withinOracleInteractionArea,isBesideObject,
} = map;


// A position from before the bench acquired its second collision tile may
// still be inside it. The nearest tile on its front is safe to stand on.
export function clearBenchOverlap(position:Point):Point {
  if(objectAt(position)?.kind!=="garden_nook")return position;
  const front={x:position.x+1,y:position.y};
  return isWalkable(front)?front:position;
}
export function crossesBench(path:readonly Point[]):boolean {
  return path.some(p=>objectAt(p)?.kind==="garden_nook");
}
