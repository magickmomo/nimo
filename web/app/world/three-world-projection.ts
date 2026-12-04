export type MapProjection = {
  halfTileWidth: number;
  halfTileHeight: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
};

export type MapView = {x:number;y:number;width:number;height:number};

/** Match the SVG's default xMidYMid meet, including letterboxing on narrow screens. */
export function fitMapView(view: MapView, width: number, height: number) {
  const pixelsPerMapUnit = Math.min(width/view.width, height/view.height);
  return {
    x: view.x + view.width/2,
    y: view.y + view.height/2,
    width: width/pixelsPerMapUnit,
    height: height/pixelsPerMapUnit,
  };
}

export function isometricCamera(map: MapProjection, centerX: number, centerY: number) {
  const difference = (centerX-map.originX)/map.halfTileWidth;
  const sum = (centerY-map.originY)/map.halfTileHeight;
  return {
    x:(sum+difference)/2,
    z:(sum-difference)/2,
    mapPixelsPerWorldUnit: map.halfTileWidth*Math.SQRT2,
    elevation: Math.asin(map.halfTileHeight/map.halfTileWidth),
  };
}
