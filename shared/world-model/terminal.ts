import type {Point,WorldObject} from "./map-layout";

export const TERMINAL_ID="terminal_001";
export const TERMINAL={id:TERMINAL_ID,x:7,y:11,kind:"terminal"} as const satisfies WorldObject;
export function isByTerminal(position:Point){
  return Math.abs(position.x-TERMINAL.x)+Math.abs(position.y-TERMINAL.y)===1;
}
