// The garden's orthographic camera approaches along +X and +Z. Keep the
// original slightly off-centre portrait so both eyes are visible at rest.
export const NIMO_VIEWER_HEADING=Math.PI/4-.16;

export function nimoPoseHeading(mode:string,lastWalkHeading:number,benchHeading:number){
  if(mode==="bench-rest"||mode==="bench-sleep")return benchHeading;
  if(mode==="idle"||mode==="think")return NIMO_VIEWER_HEADING;
  return lastWalkHeading;
}

export function easeNimoHeading(from:number,to:number,amount:number){
  const turn=Math.atan2(Math.sin(to-from),Math.cos(to-from));
  const t=Math.max(0,Math.min(1,amount));
  return from+turn*(1-(1-t)**3);
}
