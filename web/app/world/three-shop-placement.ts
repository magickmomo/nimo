// The existing store is the south-west corner of the 2×2 display footprint.
// Nothing here defines walkability: that remains owned by the live layout.
export const SHOP_ID="store_001";
export const SHOP_DISPLAY_WIDTH=1.92;
export const SHOP_DISPLAY_HEIGHT=3.10;

export function shopDisplayCenter(x:number,z:number){
  return {x:x+.5,z:z-.5};
}
