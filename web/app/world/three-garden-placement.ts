export const BENCH_ID="garden_nook_001";
export const WELL_ID="well_001";
export const ORACLE_ID="oracle_001";
export const VENDING_ID="vending_001";

export function facingAngle(from:{x:number;z:number},to:{x:number;z:number}){
  // Both models' unrotated fronts point along positive Z.
  return Math.atan2(to.x-from.x,to.z-from.z);
}

// Centre the artwork on the Oracle’s existing two-by-two simulation footprint.
export function oracleDisplayCenter(x:number,z:number){return {x:x+.5,z:z+.5};}
export const BENCH_WIDTH=1.92;
export const BENCH_DEPTH=.82;

// Quarter-turn anticlockwise as viewed from above (+Y): +X → -Z.
export const BENCH_ROTATION=Math.PI/2;
export function benchCenter(x:number,z:number){return {x,z:z-.5};}
export function benchDisplayPoint(x:number,z:number,along:number,front:number){
  const center=benchCenter(x,z);
  return {x:center.x+front,z:center.z-along};
}
export function insideBenchFootprint(anchorX:number,anchorZ:number,x:number,z:number){
  const center=benchCenter(anchorX,anchorZ);
  return Math.abs(x-center.x)<BENCH_DEPTH/2&&Math.abs(z-center.z)<BENCH_WIDTH/2;
}

// The 3D bench is offset half a tile along its nook’s Z axis.
// Match its projected centre, shifting the gallery within its own tile without changing depth.
export function galleryDisplayCenter(x:number,z:number){return {x:x+.25,z:z-.25};}

// Default kinds for the live layout. Prefer the latest inspected kind if the
// world supplies one. Decorative fruit does not represent real-time stock.
const defaultFruit:Readonly<Record<string,"amber"|"blue"|"red">>={
  tree_001:"amber",tree_002:"blue",tree_003:"red",tree_004:"amber",tree_005:"blue",
};
export function gardenTreeFruit(id:string,seen?:string|null){
  return seen==="amber"||seen==="blue"||seen==="red"?seen:defaultFruit[id];
}
