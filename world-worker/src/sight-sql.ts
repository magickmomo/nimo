import { visibleTiles, type Point } from "../../shared/world-model/world-map";

// The 9x9 field of vision can contain up to 81 tiles, exceeding D1's limit when
// x and y are bound separately. Coordinates originate solely from the fixed,
// integer, in-bounds grid returned by visibleTiles — never from model text.
export function sightInsertSql(position: Point,map?:import("../../shared/world-model/land-parcels").GardenMap): string {
  const values = (map?.visibleTiles??visibleTiles)(position)
    .map(p => `(${p.x},${p.y})`).join(",");
  return `INSERT OR IGNORE INTO world_seen(x,y) VALUES ${values}`;
}
