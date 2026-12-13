import type {Point} from "./map-layout";
import {LIVE_GARDEN_LANDMARKS} from "./live-garden-layout";

export const TERMINAL=LIVE_GARDEN_LANDMARKS.PC;
export const TERMINAL_ID=TERMINAL.id;
export function isByTerminal(position:Point){
  return Math.abs(position.x-TERMINAL.x)+Math.abs(position.y-TERMINAL.y)===1;
}
