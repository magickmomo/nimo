export type CanvasStroke={points:[number,number][];color:string;width:number;opacity?:number};
export type CanvasDrawing={title:string;paper_color?:string;strokes?:readonly CanvasStroke[]};

const HEX=/^#[0-9a-f]{6}$/i;
export const sketchPaper=(paper:unknown)=>typeof paper==="string"&&HEX.test(paper)?paper:"#faf5e9";
export const sketchInk=(color:unknown)=>typeof color==="string"&&HEX.test(color)?color:"#333333";
export const sketchWidth=(width:number,opacity?:number)=>Number.isFinite(width)?Math.min(opacity===undefined?8:16,Math.max(1,width)):1;
export const sketchOpacity=(opacity?:number)=>typeof opacity==="number"&&Number.isFinite(opacity)?Math.min(1,Math.max(0,opacity)):1;

export function SketchCanvas({drawing,className}:{drawing:CanvasDrawing;className?:string}){
 return <svg viewBox="0 0 240 180" role="img" aria-label={drawing.title} className={className}>
  <rect width="240" height="180" fill={sketchPaper(drawing.paper_color)}/>
  {(drawing.strokes??[]).map((s,i)=><polyline key={i} points={s.points.map(p=>p.join(",")).join(" ")} fill="none"
   stroke={sketchInk(s.color)} strokeWidth={sketchWidth(s.width,s.opacity)} strokeOpacity={sketchOpacity(s.opacity)}
   strokeLinecap="round" strokeLinejoin="round"/>)}
 </svg>;
}
