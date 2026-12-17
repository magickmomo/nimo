import type {Point} from "../../../shared/world-model/world-map";

export const SEAT_RECHECK_MS=15*60_000;
export type BenchSeat={position:Point;reconsiderAt:string};
export type BenchWakeReason="visitor"|"critical_hunger"|"check_in";

export const seatedRestEnabled=(env:{SEATED_REST?:string})=>env.SEATED_REST==="true";
export function occupyBench(position:Point,now:Date):BenchSeat {
  return {position:{x:position.x,y:position.y},reconsiderAt:new Date(now.getTime()+SEAT_RECHECK_MS).toISOString()};
}
export function stillOnBench(seat:BenchSeat|undefined,position:Point):boolean {
  return !!seat&&seat.position.x===position.x&&seat.position.y===position.y;
}
