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

/** Anticipate only an actual route supplied by the simulation. */
export function nimoRouteGlance(path:readonly {x:number;y:number}[]) {
  if(path.length<2)return undefined;
  const from=path[0],to=path[path.length-1];
  const x=to.x-from.x,z=to.y-from.y;
  return x||z?Math.atan2(x,z):undefined;
}

export function nimoWeightShift(time:number,enabled:boolean) {
  if(!enabled||!Number.isFinite(time))return 0;
  const phase=((time%9)+9)%9;
  if(phase<3.7||phase>6.1)return 0;
  return Math.sin((phase-3.7)/2.4*Math.PI*2)*.027;
}
