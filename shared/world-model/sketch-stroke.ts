/** Persisted, bounded vector marks. Old drawings omit shape and opacity. */
export type SketchStroke={points:[number,number][];color:string;width:number;media?:"brush"|"eraser";opacity?:number;shape?:"polygon"|"ellipse"};
export function ellipseBounds(points:readonly [number,number][]){
 const [a,b]=points;
 return {cx:(a[0]+b[0])/2,cy:(a[1]+b[1])/2,rx:Math.abs(a[0]-b[0])/2,ry:Math.abs(a[1]-b[1])/2};
}
