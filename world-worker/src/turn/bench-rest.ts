import {readLand} from "../world/land";
import {gardenMapForParcels} from "../../../shared/world-model/land-parcels";
import {WORLD_SIZE,type Point} from "../../../shared/world-model/world-map";
import {nearObject} from "../garden";
import {beginJourney} from "../journeys";
import {JourneyError,objectTravelDestination} from "../navigation";
import {getWalkablePosition} from "../world/position";

const NOOK="garden_nook_001";
export const RESTED_EVENT="RESTED";
export type BudgetPause = {
  startedAt:string;retryAt:string;status:"exhausted"|"paced"|"stopped";
  benchRest?:"pending"|"seated"|"unavailable";
};
export function isBudgetBenchRestDue(pause:BudgetPause|null,now:Date):pause is BudgetPause {
  return pause?.status==="exhausted"&&(pause.benchRest==="pending"
    ||(pause.benchRest===undefined&&Date.parse(pause.retryAt)>now.getTime()));
}
export function restAtGardenNook(position:Point) {
  if(!nearObject(position,NOOK))throw Error("Rest is available only beside the quiet garden nook");
  return "RESTED: Sat quietly on the garden nook bench.";
}

export async function continueBudgetBenchRest(db:D1Database,pause:BudgetPause,now:Date) {
  const position=await getWalkablePosition(db);
  const pauseGuard=`WHERE id=1 AND json_extract(state,'$.budgetPause.status')='exhausted'
    AND json_extract(state,'$.budgetPause.retryAt')=?
    AND COALESCE(json_extract(state,'$.budgetPause.benchRest'),'pending')='pending'`;
  if(nearObject(position,NOOK)){
    const outcome=restAtGardenNook(position);
    // Same Rest action and pose signal as a normal turn, but no decision,
    // need refill or change to either budget. Claim and journal exactly once.
    await db.batch([
      db.prepare(`UPDATE world SET state=json_set(state,'$.budgetPause.benchRest','seated',
        '$.lastRestedAt',?,'$.currentActivity','resting') ${pauseGuard}
        AND EXISTS(SELECT 1 FROM world_control WHERE id=1 AND autonomous_enabled=1)
        AND EXISTS(SELECT 1 FROM world_position WHERE id=1 AND x=? AND y=?)`)
        .bind(now.toISOString(),pause.retryAt,position.x,position.y),
      db.prepare("INSERT INTO events(kind,content,action) SELECT 'tool',?,? WHERE changes()=1")
        .bind(outcome,RESTED_EVENT),
    ]);
    return {status:"budget_wait"};
  }
  try{
    const land=await readLand(db);
    const target=objectTravelDestination(position,NOOK,{...gardenMapForParcels(land).modelPerception(position,land.length?32:WORLD_SIZE),land});
    await beginJourney(db,position,target,now);
    return {status:"action_in_progress"};
  }catch(error){
    if(!(error instanceof JourneyError))throw error;
    if(error.code==="conflicting_journey_state")return {status:"action_in_progress"};
    // A different layout can omit the nook or make it unreachable.
    await db.prepare(`UPDATE world SET state=json_set(state,'$.budgetPause.benchRest','unavailable') ${pauseGuard}`)
      .bind(pause.retryAt).run();
    return {status:"budget_wait"};
  }
}
