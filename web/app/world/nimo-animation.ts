import type {InteractionLook} from "../../../shared/world-model/world";
import type {Point} from "../../lib/world-map";

export const INTERACTION_LOOK_MS=20_000;
export function interactionHeading(look:InteractionLook|undefined,at:Point,now:number,canTurn:boolean,displayCenter?:{x:number;z:number}) {
  if(!look||!canTurn||look.from.x!==at.x||look.from.y!==at.y)return undefined;
  const started=Date.parse(look.at),age=now-started;
  if(!Number.isFinite(age)||age<0||age>=INTERACTION_LOOK_MS)return undefined;
  const target=displayCenter??{x:look.target.x,z:look.target.y};
  const dx=target.x-at.x,dz=target.z-at.y;
  return dx||dz?Math.atan2(dx,dz):undefined;
}

// Grid x is scene X; grid y is scene Z. The model's face points along +Z.
export function nimoHeading(path:readonly {x:number;y:number}[],progress:number,walking:boolean) {
  if(path.length<2||(!walking&&progress<=0))return undefined;
  const step=Math.min(path.length-2,Math.max(0,(walking?Math.floor(progress):Math.ceil(progress)-1)));
  const from=path[step],to=path[step+1];
  const x=to.x-from.x,z=to.y-from.y;
  return x||z?Math.atan2(x,z):undefined;
}

export function nimoBlink(time:number,reducedMotion:boolean) {
  if(reducedMotion)return false;
  const cycle=(time+3.1)%5.7;
  return cycle>=5.51&&cycle<5.69;
}
