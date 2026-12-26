import {readGardenMap} from "./land";
import { type Point } from "../../../shared/world-model/world-map";

type VisitedRow = Point & { visit_count: number; first_visited: string; last_visited: string };
type InspectedRow = Point & { kind: string; description: string; inspection_count: number; last_inspected: string };
export async function environmentMemory(db: D1Database) {
  const [visits, inspections, seen] = await Promise.all([
    db.prepare("SELECT x,y,visit_count,first_visited,last_visited FROM world_visited ORDER BY first_visited ASC").all<VisitedRow>(),
    db.prepare("SELECT x,y,kind,description,inspection_count,last_inspected FROM world_inspected ORDER BY last_inspected DESC").all<InspectedRow>(),
    db.prepare("SELECT x,y FROM world_seen ORDER BY first_seen ASC").all<Point>(),
  ]);
  return { visited: visits.results, inspected: inspections.results, seen: seen.results };
}
// Compact decisions need sightings only at object coordinates for the action
// menu; terrain, visibility and travel use the live map, not the visit log.
export async function decisionEnvironmentMemory(db:D1Database,compact:boolean,map?:import("../../../shared/world-model/land-parcels").GardenMap){
  if(!compact)return environmentMemory(db);
  const coordinates=(map??await readGardenMap(db)).objects.map(({x,y})=>({x,y}));
  const seen=await db.prepare(`SELECT o.value ->> '$.x' AS x,o.value ->> '$.y' AS y
    FROM json_each(?) o WHERE EXISTS(SELECT 1 FROM world_seen s
      WHERE s.x=o.value ->> '$.x' AND s.y=o.value ->> '$.y')`)
    .bind(JSON.stringify(coordinates)).all<Point>();
  return {seen:seen.results,visited:[],inspected:[]};
}
