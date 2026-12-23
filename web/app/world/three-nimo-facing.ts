// Face along +Z until the first persisted journey provides a heading.
export const NIMO_INITIAL_HEADING=0;

export function nimoPoseHeading(mode:string,lastWalkHeading:number,benchHeading:number,lookHeading?:number){
  if(mode==="bench-rest"||mode==="bench-sleep")return benchHeading;
  if(mode!=="walk"&&mode!=="sleep"&&lookHeading!==undefined&&Number.isFinite(lookHeading))return lookHeading;
  return lastWalkHeading;
}

export function easeNimoHeading(from:number,to:number,amount:number){
  const turn=Math.atan2(Math.sin(to-from),Math.cos(to-from));
  const t=Math.max(0,Math.min(1,amount));
  return from+turn*(1-(1-t)**3);
}
