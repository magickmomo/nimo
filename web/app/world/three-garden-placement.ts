export const BENCH_ID="garden_nook_001";
export const WELL_ID="well_001";
export const BENCH_WIDTH=1.92;
export const BENCH_DEPTH=.82;

export function benchCenter(x:number,z:number){return {x:x+.5,z};}

// Default kinds for the live layout. Prefer the latest inspected kind if the
// world supplies one. Decorative fruit does not represent real-time stock.
const defaultFruit:Readonly<Record<string,"amber"|"blue"|"red">>={
  tree_001:"amber",tree_002:"blue",tree_003:"red",tree_004:"amber",tree_005:"blue",
};
export function gardenTreeFruit(id:string,seen?:string|null){
  return seen==="amber"||seen==="blue"||seen==="red"?seen:defaultFruit[id];
}
