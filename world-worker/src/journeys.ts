import {readGardenMap} from "./world/land";
import {EXPANDED_SIZE,type GardenMap} from "../../shared/world-model/land-parcels";
import { JourneyError } from "./navigation";
import { displayPoint, type Point } from "../../shared/world-model/world-map";
import { completedStepIndex, resumeStartTime } from "./journey-clock";
import { sightInsertSql } from "./sight-sql";

export const WALK_STEP_MS = 1500;
export type JourneyStatus = "idle" | "travelling" | "paused";
export type JourneyRow = {
  id: number;
  status: JourneyStatus;
  path: string;
  step_index: number;
  step_ms: number;
  started_at: string | null;
  paused_at: string | null;
};
export type JourneySnapshot = {
  status: JourneyStatus;
  path: Point[];
  stepIndex: number;
  stepMs: number;
  startedAt: string | null;
  pausedAt: string | null;
};

const parsePath = (value: string): Point[] => {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.length > EXPANDED_SIZE * EXPANDED_SIZE ||
      !parsed.every(p => p && Number.isInteger(p.x) && Number.isInteger(p.y) &&
        p.x >= 0 && p.x < EXPANDED_SIZE && p.y >= 0 && p.y < EXPANDED_SIZE))
    throw new Error("Corrupt persisted journey path");
  return parsed as Point[];
};

export async function journeyRow(db: D1Database): Promise<JourneyRow> {
  const row = await db.prepare("SELECT * FROM world_journey WHERE id=1").first<JourneyRow>();
  if (!row) throw new Error("World 003 migration missing: apply 006_journeys_and_vision.sql");
  return row;
}
export async function journeySnapshot(db: D1Database): Promise<JourneySnapshot> {
  const row = await journeyRow(db);
  return {
    status: row.status,
    path: parsePath(row.path),
    stepIndex: row.step_index,
    stepMs: row.step_ms,
    startedAt: row.started_at,
    pausedAt: row.paused_at,
  };
}

function sightInsert(db: D1Database, position: Point,map?:GardenMap): D1PreparedStatement {
  return db.prepare(sightInsertSql(position,map));
}
export async function recordSight(db: D1Database, position: Point,map?:GardenMap): Promise<void> {
  await sightInsert(db,position,map??await readGardenMap(db)).run();
}

export async function beginJourney(db: D1Database, from: Point, to: Point, now = new Date()): Promise<Point[]> {
  const {inBounds,isWalkable,shortestPath}=await readGardenMap(db);
  if (!inBounds(to)) throw new JourneyError("invalid_coordinates");
  if (!isWalkable(to)) throw new JourneyError("blocked_destination");
  if (from.x===to.x && from.y===to.y) throw new JourneyError("already_at_destination");
  const route = shortestPath(from,to);
  if (!route) throw new JourneyError("unreachable_destination");
  const claimed = await db.prepare(`UPDATE world_journey
    SET status='travelling',path=?,step_index=0,step_ms=?,started_at=?,paused_at=NULL
    WHERE id=1 AND status='idle'
      AND EXISTS(SELECT 1 FROM world_position WHERE id=1 AND x=? AND y=?)
      AND EXISTS(SELECT 1 FROM world_control WHERE id=1 AND autonomous_enabled=1)`)
    .bind(JSON.stringify(route), WALK_STEP_MS, now.toISOString(), from.x, from.y).run();
  if (claimed.meta.changes !== 1) throw new JourneyError("conflicting_journey_state");
  return route;
}

export async function advanceJourney(db: D1Database, now = new Date(), instant = false):
  Promise<{status:"idle"|"travelling"|"paused"|"completed";position?:Point;route?:Point[];arrivalEventId?:number}> {
  const row = await journeyRow(db);
  if(row.status==="idle")return {status:"idle"};
  const map=await readGardenMap(db);
  const {isWalkable}=map;
  const route = parsePath(row.path);
  // A saved route may cross a tile occupied by a newer layout.
  if(route.slice(row.step_index).some(point=>!isWalkable(point))){
    const [cancelled]=await db.batch([
      db.prepare(`UPDATE world_journey
        SET status='idle',path='[]',step_index=0,started_at=NULL,paused_at=NULL
        WHERE id=1 AND status=? AND step_index=? AND started_at IS ? AND path=?`)
        .bind(row.status,row.step_index,row.started_at,row.path),
      db.prepare(`UPDATE action_trace SET status='failed',result='Garden layout now blocks route',
        finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE changes()=1 AND id=(SELECT MAX(id) FROM action_trace WHERE kind='travel' AND status='running')`),
    ]);
    return {status:cancelled.meta.changes===1?"idle":row.status};
  }
  if(row.status==="paused")return {status:"paused"};
  const start = Date.parse(row.started_at || "");
  if (!Number.isFinite(start) || route.length < 2) throw new Error("Invalid active journey");
  const targetIndex = instant ? route.length-1 : completedStepIndex(start,now.getTime(),row.step_ms,route.length,row.step_index);
  let currentIndex = row.step_index;
  // Steps are claimed in D1. If a scheduled invocation overlaps, the
  // second one cannot claim the same step and double-count a visit.
  while (currentIndex < targetIndex) {
    const nextIndex = currentIndex+1;
    const next = route[nextIndex];
    const previous = route[currentIndex];
    // D1 batch executes as one transaction. A competing invocation cannot
    // claim the same waypoint, and a failed batch rolls back the claim too.
    const results = await db.batch([
      db.prepare(`UPDATE world_journey SET step_index=?
        WHERE id=1 AND status='travelling' AND step_index=?`)
        .bind(nextIndex,currentIndex),
      db.prepare(`UPDATE world_position SET x=?,y=?,updated_at=?
        WHERE id=1 AND x=? AND y=?
          AND EXISTS(SELECT 1 FROM world_journey
            WHERE id=1 AND status='travelling' AND step_index=?)`)
        .bind(next.x,next.y,now.toISOString(),previous.x,previous.y,nextIndex),
      db.prepare(`INSERT INTO world_visited(x,y,visit_count)
        SELECT ?,?,1 WHERE changes()=1
        ON CONFLICT(x,y) DO UPDATE SET visit_count=world_visited.visit_count+1,
          last_visited=strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
        .bind(next.x,next.y),
      sightInsert(db,next,map),
      // Only new discoveries earn exploration rewards. A repeat visit is
      // recorded in world_visited, but a zero-point reward adds no value.
      // Keeping this in the step transaction preserves retry safety.
      db.prepare(`INSERT OR IGNORE INTO world_rewards(source_key,action,points,detail)
        SELECT ?,'explore_tile',10,?
        WHERE EXISTS(SELECT 1 FROM world_visited WHERE x=? AND y=? AND visit_count=1)
          AND EXISTS(SELECT 1 FROM world_journey WHERE id=1 AND step_index=?)
          AND EXISTS(SELECT 1 FROM world_position WHERE id=1 AND x=? AND y=?)`)
        .bind(`journey:${row.started_at}:step:${nextIndex}`,
          `Reached tile (${displayPoint(next).x}, ${displayPoint(next).y})`,
          next.x,next.y,nextIndex,next.x,next.y),
    ]);
    if (results[0].meta.changes !== 1) return {status:"travelling"};
    if (results[1].meta.changes !== 1) throw new Error("Journey position out of sync; pause and investigate");
    // Per-waypoint state is already persisted above. Avoid redundant trace
    // and experience rows on each step; the active journey trace stays visible
    // and the final arrival event records completion.
    currentIndex = nextIndex;
  }
  if (currentIndex === route.length-1) {
    const arrival = displayPoint(route[route.length-1]);
    // Commit completion and its verified journal event together, exactly once.
    const completed = await db.batch([
      db.prepare(`UPDATE world_journey
        SET status='idle', paused_at=NULL
        -- Preserve started_at and the route briefly for the dashboard to
        -- replay missed short walks after a ten-second snapshot poll.
        -- beginJourney replaces both when the next trip begins.
        WHERE id=1 AND status='travelling' AND step_index=?`)
        .bind(currentIndex),
      db.prepare(`INSERT INTO events(kind,content,action)
        SELECT 'tool',?,'TRAVEL_OK' WHERE changes()=1`)
        .bind(`TRAVEL OK: arrived at (${arrival.x}, ${arrival.y}) after ${route.length-1} steps`),
    ]);
    if (completed[0].meta.changes === 1) {
      await db.prepare(`UPDATE action_trace SET status='completed',
        result=?,finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE id=(SELECT MAX(id) FROM action_trace WHERE kind='travel' AND status='running')`)
        .bind(`Arrived at (${arrival.x},${arrival.y}) after ${route.length-1} steps`).run();
      return {status:"completed",position:route[route.length-1],route,arrivalEventId:completed[1].meta.last_row_id};
    }
  }
  return {status:"travelling"};
}

export async function pauseJourney(db: D1Database, now = new Date()) {
  // First catch up any steps whose elapsed time has already passed.
  await advanceJourney(db,now);
  await db.prepare(`UPDATE world_journey SET status='paused',paused_at=?
    WHERE id=1 AND status='travelling'`).bind(now.toISOString()).run();
}
export async function resumeJourney(db: D1Database, now = new Date()) {
  const row = await journeyRow(db);
  if (row.status !== "paused") return;
  const pausedAt = Date.parse(row.paused_at || "");
  const start = Date.parse(row.started_at || "");
  if (!Number.isFinite(pausedAt) || !Number.isFinite(start)) throw new Error("Invalid paused journey");
  await db.prepare(`UPDATE world_journey SET status='travelling',started_at=?,paused_at=NULL
    WHERE id=1 AND status='paused'`)
    .bind(new Date(resumeStartTime(start,pausedAt,now.getTime())).toISOString()).run();
}
