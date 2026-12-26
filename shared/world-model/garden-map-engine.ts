import type { Direction, GardenLayout, Point, SceneryKind, WorldObject } from "./map-layout";

export function destination(from: Point, direction: Direction): Point {
  const delta: Record<Direction, Point> = {
    north: {x:0,y:-1}, south: {x:0,y:1}, east:{x:1,y:0}, west:{x:-1,y:0},
  };
  return { x: from.x + delta[direction].x, y: from.y + delta[direction].y };
}
export function inspectedDescription(kind: SceneryKind): string {
  // Deterministic information from the game world, not model-generated lore.
  const descriptions: Record<SceneryKind, string> = {
    tree: "A rooted tree with a broad green canopy and a narrow trunk. It occupies this tile and blocks walking.",
    rock: "A solid grey rock resting on the grass. It occupies this tile and blocks walking.",
    shrub: "A low cluster of leafy green bushes. It occupies this tile and blocks walking.",
    machine: "A freestanding vending machine with a lit display and slots for items. It occupies this tile and blocks walking.",
    well: "A stone well with fresh water; a watering can is stored here. It blocks walking.",
    store: "A general store with a produce-buying counter. It buys fruit and harvested crops for coins.",
    plot: "A small allotment soil plot where seeds can be planted and watered. Check its current growing state.",
    terminal: "A small wooden desk with a warm green computer screen and keyboard. Nearby you can write a private code draft for review. It does not run code.",
    gallery_wall: "A timber gallery wall beside the garden nook. Hang one finished sketch here; visitors can see it. It blocks walking.",
    garden_nook: "A quiet garden nook with a simple wooden bench and a few low plants, surrounded by open grass. Nimo can rest beside it.",
    oracle: "An enormous ancient stone-and-metal monument, carved with luminous blue symbols. An inscription invites questions about things beyond this world. It answers questions but does not command you. It occupies a 2 by 2 area.",
  };
  return descriptions[kind];
}

/** User-facing and model-facing coordinates are always one-based (1–16).
 * D1 and the SVG use zero-based coordinates internally.
 */
export function displayPoint(point: Point): Point {
  return { x: point.x + 1, y: point.y + 1 };
}
export function directionOf(from: Point, to: Point): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const vertical = dy < 0 ? "north" : dy > 0 ? "south" : "";
  const horizontal = dx < 0 ? "west" : dx > 0 ? "east" : "";
  return vertical && horizontal ? `${vertical}-${horizontal}` : vertical || horizontal || "here";
}
export function observableProperties(object: WorldObject) {
  return { kind:object.kind, appearance:inspectedDescription(object.kind), blocksMovement:true, position:displayPoint(object) };
}

/** Construct deterministic map rules from public, static layout data. */
export function createGardenMap(layout: GardenLayout) {
  const { size: WORLD_SIZE, perceptionRadius: PERCEPTION_RADIUS } = layout;
  if (!Number.isSafeInteger(WORLD_SIZE) || WORLD_SIZE < 1 ||
      !Number.isSafeInteger(PERCEPTION_RADIUS) || PERCEPTION_RADIUS < 0) {
    throw new Error("Invalid garden size or sight radius");
  }
  const WORLD_OBJECTS = layout.objects.map(o => ({ ...o }));
  const objectsById = new Map<string, WorldObject>();
  const occupied = new Map<string, WorldObject>();
  const occupiedTiles = new Map<string, Point[]>();
  const tileKey = (p: Point) => `${p.x},${p.y}`;
  for (const object of WORLD_OBJECTS) {
    if (!object.id || objectsById.has(object.id)) throw new Error("Missing or duplicate garden object ID");
    objectsById.set(object.id, object);
    const {width=1,height=1,offsetX=0,offsetY=0}=layout.footprints?.[object.id]??{};
    const origin={x:object.x+offsetX,y:object.y+offsetY};
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0) ||
        !inBounds(object) || !inBounds(origin) || !inBounds({x:origin.x+width-1,y:origin.y+height-1})) {
      throw new Error(`Invalid footprint: ${object.id}`);
    }
    const footprint:Point[]=[];
    for(let y=origin.y;y<origin.y+height;y++)
      for(let x=origin.x;x<origin.x+width;x++) {
        const key = tileKey({ x, y });
        if (occupied.has(key)) throw new Error(`Overlapping garden objects at ${key}`);
        occupied.set(key, object);
        footprint.push({x,y});
      }
    occupiedTiles.set(object.id,footprint);
  }
  for (const id of Object.keys(layout.footprints ?? {}))
    if (!objectsById.has(id)) throw new Error(`Footprint for unknown object: ${id}`);
  if (!isWalkable(layout.startPosition)) throw new Error("Garden start must be on a walkable tile");

  const oracle = layout.oracle && objectsById.get(layout.oracle.objectId);
  const radius = layout.oracle?.interactionRadius ?? 0;
  if (layout.oracle && (oracle?.kind !== "oracle" || !Number.isFinite(radius) || radius <= 0))
    throw new Error("Invalid garden Oracle configuration");
  function distanceToOracleFootprint(position: Point): number {
    if (!oracle) return Infinity;
    return distanceToObject(position,oracle.id);
  }
  function withinOracleInteractionArea(position: Point): boolean {
    const distance = distanceToOracleFootprint(position);
    return distance > 0 && distance <= radius;
  }

  function inBounds(p: Point) {
    return Number.isInteger(p.x) && Number.isInteger(p.y) &&
      p.x >= 0 && p.x < WORLD_SIZE && p.y >= 0 && p.y < WORLD_SIZE && (!layout.tileExists || layout.tileExists(p));
  }
  function objectById(id: string) { return objectsById.get(id); }
  function objectAt(p: Point) {
    return inBounds(p) ? occupied.get(tileKey(p)) : undefined;
  }
  function isWalkable(p: Point) {
    return inBounds(p) && !objectAt(p);
  }
  function distanceToObject(position:Point,id:string){
    return Math.min(Infinity,...(occupiedTiles.get(id)??[]).map(p=>Math.abs(p.x-position.x)+Math.abs(p.y-position.y)));
  }
  function isBesideObject(position:Point,id:string){return isWalkable(position)&&distanceToObject(position,id)===1;}
  function visibleTiles(position: Point, radius = PERCEPTION_RADIUS): Point[] {
    const tiles: Point[] = [];
    for (let y = Math.max(0,position.y-radius); y <= Math.min(WORLD_SIZE-1,position.y+radius); y++)
      for (let x = Math.max(0,position.x-radius); x <= Math.min(WORLD_SIZE-1,position.x+radius); x++)
        if(inBounds({x,y}))tiles.push({x,y});
    return tiles;
  }
  function perceive(position: Point, radius = PERCEPTION_RADIUS) {
    const visible = visibleTiles(position,radius);
    const visibleObjects = WORLD_OBJECTS.filter(o =>
      Math.abs(o.x-position.x) <= radius &&
      Math.abs(o.y-position.y) <= radius
    ).map(o => ({ id:o.id, type:o.kind, x:o.x, y:o.y,
      distance: o.kind==="garden_nook"?distanceToObject(position,o.id):Math.abs(o.x-position.x)+Math.abs(o.y-position.y) }));
    const directions = (["north","south","east","west"] as const).map(direction => {
      const to = destination(position,direction);
      const obstacle = objectAt(to);
      return { direction, canMove:isWalkable(to), blockedBy:!inBounds(to)?"world edge":obstacle?.kind ?? null };
    });
    return { position, worldSize: WORLD_SIZE, perceptionRadius:radius,
      visionShape:radius>=WORLD_SIZE?`entire ${WORLD_SIZE}x${WORLD_SIZE} world`:`${2*PERCEPTION_RADIUS+1}x${2*PERCEPTION_RADIUS+1} square clipped to world`,terrain:"grass",
      visibleTiles: visible, visibleObjects, directions,
      coordinates:"zero-based: x increases east, y increases south" };
  }

  // Deterministic shortest path around objects; never let the model invent
  // intermediate moves or route through scenery.
  function shortestPath(start: Point, target: Point): Point[] | null {
    if (!isWalkable(start) || !isWalkable(target)) return null;
    const key = (p: Point) => `${p.x},${p.y}`;
    const parents = new Map<string, Point | null>([[key(start),null]]);
    const queue: Point[] = [start];
    const directions: Direction[] = ["north","east","south","west"];
    for (let at=0; at<queue.length; at++) {
      const p = queue[at];
      if (p.x === target.x && p.y === target.y) {
        const route: Point[] = [];
        let node: Point | null = p;
        while (node) { route.push(node); node = parents.get(key(node)) ?? null; }
        return route.reverse();
      }
      for (const direction of directions) {
        const next = destination(p,direction);
        if (!isWalkable(next) || parents.has(key(next))) continue;
        parents.set(key(next),p);
        queue.push(next);
      }
    }
    return null;
  }

  function modelPerception(position: Point, radius = PERCEPTION_RADIUS) {
    const raw = perceive(position,radius);
    return {
      position: displayPoint(position),
      worldSize: WORLD_SIZE,
      perceptionRadius: radius,
      visionShape: raw.visionShape,
      visibleTiles: raw.visibleTiles.map(p => ({
        ...displayPoint(p), terrain:"grass", object: objectAt(p)?.kind ?? null,
        objectId: objectAt(p)?.id ?? null,
      })),
      terrain: raw.terrain,
      visibleObjects: raw.visibleObjects.map(o => ({
        id: o.id, type: o.type, position: displayPoint(o), direction: directionOf(position,o),
        distance: o.distance, directlyAdjacent: o.distance === 1,
      })),
      directions: raw.directions.map(d => ({
        direction: d.direction, destination: d.blockedBy === "world edge" ? null : displayPoint(destination(position,d.direction)),
        canMove: d.canMove, blockedBy: d.blockedBy,
        canInspect: !!objectAt(destination(position,d.direction)),
        objectId: objectAt(destination(position,d.direction))?.id ?? null,
      })),
      coordinates: `ONE-BASED: x and y range 1–${WORLD_SIZE}; north decreases y; south increases y; west decreases x; east increases x. Directions refer to grid axes, not diagonal directions on the isometric screen.`,
      inspectionRule: "inspect(direction) succeeds ONLY when that adjacent tile has an object and canInspect=true",
    };
  }

  return {
    objects: WORLD_OBJECTS as readonly WorldObject[], inBounds, objectById, objectAt, isWalkable,
    visibleTiles, perceive, shortestPath, modelPerception, distanceToOracleFootprint, withinOracleInteractionArea,isBesideObject,
  };
}
