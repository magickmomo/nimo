export const GRASS_PALETTE=["#568b47","#729f4d","#91b768","#aacb65","#bed77a"] as const;

/** Close tones under the blades keep the ground reading as a single meadow. */
export function meadowGroundColor(x:number,z:number){
  const sun=.5+.5*Math.sin(x*.31+z*.18+Math.cos(z*.37)*.64);
  const shade=.5+.5*Math.cos(x*.46-z*.26);
  return `rgb(${Math.round(115+22*sun+5*shade)},${Math.round(154+23*sun+7*shade)},${Math.round(78+12*sun+5*shade)})`;
}
