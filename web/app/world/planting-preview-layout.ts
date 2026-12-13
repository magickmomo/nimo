// Presentation-only mock-up. Keep the live plot IDs and save coordinates untouched.
export const PREVIEW_BED={id:"allotment-display-only",x:11,y:11,kind:"plot"} as const;
export function plantingDisplayPoint(id:string,x:number,y:number){
  return id==="plot_003"?{x:x-2,y:y+1}:{x,y};
}
