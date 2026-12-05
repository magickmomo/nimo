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
  distanceToOracleFootprint, withinOracleInteractionArea,
} = map;
