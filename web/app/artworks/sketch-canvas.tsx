import {ellipseBounds,type SketchStroke} from "../../../shared/world-model/sketch-stroke";
export type CanvasStroke=SketchStroke;
export type CanvasDrawing={title:string;paper_color?:string;strokes?:readonly CanvasStroke[]};

const HEX=/^#[0-9a-f]{6}$/i;
export const sketchPaper=(paper:unknown)=>typeof paper==="string"&&HEX.test(paper)?paper:"#faf5e9";
export const sketchInk=(color:unknown)=>typeof color==="string"&&HEX.test(color)?color:"#333333";
export const sketchWidth=(width:number,opacity?:number,media?:CanvasStroke["media"])=>Number.isFinite(width)?Math.min(media==="eraser"?32:media==="brush"||opacity!==undefined?16:8,Math.max(1,width)):1;
export const sketchOpacity=(opacity?:number)=>typeof opacity==="number"&&Number.isFinite(opacity)?Math.min(1,Math.max(0,opacity)):1;

// Shared SVG rendering for the full artwork and the small world gallery.
export function SketchMark({mark:s,paper,minWidth=1}:{mark:CanvasStroke;paper?:string;minWidth?:number}){
 const color=s.media==="eraser"?sketchPaper(paper):sketchInk(s.color),opacity=sketchOpacity(s.opacity);
 if(s.shape==="polygon")return <polygon points={s.points.map(p=>p.join(",")).join(" ")} fill={color} fillOpacity={opacity} fillRule="evenodd"/>;
 if(s.shape==="ellipse"&&s.points.length===2)return <ellipse {...ellipseBounds(s.points)} fill={color} fillOpacity={opacity}/>;
 return <polyline points={s.points.map(p=>p.join(",")).join(" ")} fill="none" stroke={color}
  strokeWidth={Math.max(minWidth,sketchWidth(s.width,s.opacity,s.media))} strokeOpacity={opacity}
  strokeLinecap="round" strokeLinejoin="round"/>;
}
export function SketchCanvas({drawing,className}:{drawing:CanvasDrawing;className?:string}){
 return <svg viewBox="0 0 240 180" role="img" aria-label={drawing.title} className={className}>
  <rect width="240" height="180" fill={sketchPaper(drawing.paper_color)}/>
  {(drawing.strokes??[]).map((s,i)=><SketchMark key={i} mark={s} paper={drawing.paper_color}/>)}
 </svg>;
}
