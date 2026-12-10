import {clearBenchOverlap,type Point} from "../../../shared/world-model/world-map";

export async function getPosition(db: D1Database): Promise<Point> {
  const position = await db.prepare("SELECT x,y FROM world_position WHERE id=1").first<Point>();
  if (!position) throw new Error("World position missing: run migration 004_world_position.sql");
  return position;
}


// The only repair is for a saved position made invalid by the expanded bench.
// Read-only snapshot callers keep using getPosition.
export async function getWalkablePosition(db:D1Database):Promise<Point> {
  const position=await getPosition(db);
  const clear=clearBenchOverlap(position);
  if(clear===position)return position;
  const claimed=await db.prepare(`UPDATE world_position SET x=?,y=?,updated_at=?
    WHERE id=1 AND x=? AND y=? AND EXISTS(SELECT 1 FROM world_journey WHERE id=1 AND status='idle')`)
    .bind(clear.x,clear.y,new Date().toISOString(),position.x,position.y).run();
  return claimed.meta.changes===1?clear:getPosition(db);
}
