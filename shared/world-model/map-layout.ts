export type Point = { x: number; y: number };
export type Direction = "north" | "south" | "east" | "west";
export type SceneryKind = "tree" | "rock" | "shrub" | "machine" | "well" | "store" | "plot" | "oracle" | "garden_nook" | "gallery_wall" | "terminal";
export type WorldObject = Point & { id: string; kind: SceneryKind };

export type ObjectFootprint = { width: number; height: number; offsetX?: number; offsetY?: number };
export type GardenLayout = {
  size: number;
  tileExists?: (point:Point)=>boolean;
  startPosition: Point;
  perceptionRadius: number;
  objects: readonly WorldObject[];
  footprints?: Readonly<Record<string, ObjectFootprint>>;
  oracle?: { objectId: string; interactionRadius: number };
};
