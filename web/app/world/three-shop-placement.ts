// The existing store is the south-west corner of the 3×2 display footprint.
// Nothing here defines walkability: that remains owned by the live layout.
export const SHOP_ID="store_001";
export const SHOP_DISPLAY_WIDTH=2.92;
export const SHOP_DISPLAY_DEPTH=1.92;
export const SHOP_DISPLAY_HEIGHT=3.10;

export function shopDisplayCenter(x:number,z:number){
  return {x:x+1,z:z-.5};
}

// The model is rotated a quarter turn, so its source axes swap. Fit uniformly
// within the apron; stretching the building to fill it would distort the roof.
export function shopDisplayScale(size:{x:number;y:number;z:number}){
  return Math.min(SHOP_DISPLAY_WIDTH/Math.max(size.z,.001),
    (SHOP_DISPLAY_DEPTH-.04)/Math.max(size.x,.001),SHOP_DISPLAY_HEIGHT/Math.max(size.y,.001));
}

export function shopDisplayCorners(){
  const x=SHOP_DISPLAY_WIDTH/2,z=SHOP_DISPLAY_DEPTH/2;
  return [{x:-x,z:-z},{x,z:-z},{x,z},{x:-x,z}];
}
