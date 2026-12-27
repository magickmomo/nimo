import type {SketchStroke} from "../sketchbook";
import {artworkPixels, artworkPng, base64} from "../artwork-inspection";

export const drawingGuidance="Top-left origin; +x right, +y down. Consider broad shapes, focal point, palette, empty space, varied widths. Explore freely; review/revise when useful.";
export type DrawingFeedbackMode="baseline"|"guidance"|"spatial"|"visual";
export const drawingMode=(mode?:string):DrawingFeedbackMode=>mode==="guidance"||mode==="spatial"||mode==="visual"?mode:"baseline";

/** Approximate visible mark coverage, measured from the same composited raster
 * as the inspection image. A mark matching the paper is deliberately invisible. */
export function spatialSummary(strokes:readonly SketchStroke[],paper:string){
 const pixels=artworkPixels(strokes,paper),rgb=new Uint8Array(3);
 // Pixel 0 may be marked: use the actual paper, not a sampled corner.
 const background=/^#[0-9a-f]{6}$/i.test(paper)?parseInt(paper.slice(1),16):0xfaf5e9;
 rgb[0]=background>>16;rgb[1]=background>>8;rgb[2]=background;
 const cells=new Uint16Array(12*9),quadrants=[0,0,0,0],colors=new Map<string,number>();
 let count=0,xsum=0,ysum=0;
 for(let y=0;y<180;y++)for(let x=0;x<240;x++){
  const n=(y*240+x)*4, r=pixels[n],g=pixels[n+1],b=pixels[n+2];
  if(r===rgb[0]&&g===rgb[1]&&b===rgb[2])continue;
  count++;xsum+=x;ysum+=y;
  cells[Math.floor(y/20)*12+Math.floor(x/20)]++;
  quadrants[(y>=90?2:0)+(x>=120?1:0)]++;
  const color="#"+[r,g,b].map(v=>v.toString(16).padStart(2,"0")).join("");
  colors.set(color,(colors.get(color)??0)+1);
 }
 const map=Array.from({length:9},(_,y)=>Array.from(cells.slice(y*12,y*12+12),v=>v===0?".":v<40?":":v<200?"+":"#").join("")).join("/");
 // Largest empty axis-aligned rectangle on the coarse grid, in canvas px.
 let empty=[0,0,0,0],best=0;
 for(let top=0;top<9;top++)for(let left=0;left<12;left++)for(let bottom=top;bottom<9;bottom++){
  let right=left;
  while(right<12&&Array.from({length:bottom-top+1},(_,i)=>cells[(top+i)*12+right]).every(n=>n===0))right++;
  const area=(right-left)*(bottom-top+1);
  if(area>best){best=area;empty=[left*20,top*20,right*20,(bottom+1)*20];}
 }
 const recent=strokes.slice(-3).map(s=>{
  const xs=s.points.map(p=>p[0]),ys=s.points.map(p=>p[1]);
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
 });
 return {coveragePct:Math.round(count/432),quadrantsPct:quadrants.map(n=>Math.round(n/108)),
  centre:count?[Math.round(xsum/count),Math.round(ysum/count)]:null,
  dominantVisibleColours:[...colors].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,3).map(([c,n])=>[c,Math.round(n/count*100)]),
  recentBounds:recent, largestEmptyRect:best?empty:null,map,legend:"20px cells, top row first; . empty : sparse + partial # dense; quadrants TL/TR/BL/BR"};
}

export async function canvasImage(strokes:readonly SketchStroke[],paper:string,grid:boolean){
 return {type:"input_image" as const,image_url:"data:image/png;base64,"+base64(await artworkPng(strokes,paper,grid)),detail:"low" as const};
}

/** Compact actor card, leaving the full deterministic structure available for tests. */
export function spatialCard(s:ReturnType<typeof spatialSummary>){
 if(!s.centre)return "No visible marks"+(s.recentBounds.length?"; recent boxes "+s.recentBounds.map(b=>b.join(",")).join(";"):"");
 return "Ink "+s.coveragePct+"%; TL/TR/BL/BR "+s.quadrantsPct.join("/")+"%; centroid "+s.centre.join(",")+
  "; colours (% ink) "+s.dominantVisibleColours.map(([c,n])=>c+":"+n).join(" ")+
  "; recent boxes "+s.recentBounds.map(b=>b.join(",")).join(";")+
  "; empty box "+(s.largestEmptyRect?.join(",")??"none")+
  "; 20px grid .empty :sparse +partial #dense /rows "+s.map;
}
