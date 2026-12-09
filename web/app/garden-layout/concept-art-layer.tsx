import type {Point} from "../../../shared/world-model/map-layout";
import {PATH_TILES,PATH_HALF_WIDTH,onConceptPath} from "./layout-concept";

type Project=(p:Point)=>Point;
const point=(p:Point)=>`${p.x},${p.y}`;
const directions=[["east",1,0],["south",0,1]] as const;

export function ConceptPaths({project}:{project:Project}){
  const tiles=[...PATH_TILES.values()];
  const d=tiles.flatMap(t=>directions.filter(([arm])=>t[arm]).map(([,dx,dy])=>
    `M${point(project(t))}L${point(project({x:t.x+dx,y:t.y+dy}))}`,
  )).join("");
  // Each segment shares full-width ends with adjacent tiles, so turns and junctions have no grid seams.
  const w=2*PATH_HALF_WIDTH*2*29*16/Math.hypot(29,16);
  const gravel=tiles.flatMap(({x,y})=>Array.from({length:10},(_,i)=>{
    const dx=Math.sin(x*19+y*33+i*17)*.45,dy=Math.sin(x*37+y*13+i*19)*.45;
    if(!onConceptPath(x+dx,y+dy))return null;
    const p=project({x:x+dx,y:y+dy});
    return <ellipse key={`${x}:${y}:${i}`} cx={p.x} cy={p.y} rx={.65+i%3*.28} ry=".64"
      fill={i%3===0?"#97836a":"#f9edc9"} opacity=".43"/>;
  }));
  return <g aria-hidden="true" data-concept-paths={tiles.length}>
    <path d={d} fill="none" stroke="#85915e" strokeWidth={w+4} strokeLinecap="round"/>
    <path d={d} fill="none" stroke="#b29666" strokeWidth={w+1} strokeLinecap="round"/>
    <path d={d} fill="none" stroke="#d5be90" strokeWidth={w-1} strokeLinecap="round"/>
    {gravel}
  </g>;
}

export function ConceptEntranceArch(){
  return <g aria-hidden="true">
    <path d="M-28 7 28-23" stroke="#405b3c" strokeWidth="8" opacity=".25" strokeLinecap="round"/>
    <path d="M-24 5v-24q2-15 24-28t24 2v24" fill="none" stroke="#624c38" strokeWidth="7" strokeLinecap="round"/>
    <path d="M-24 5v-24q2-15 24-28t24 2v24" fill="none" stroke="#a78156" strokeWidth="4" strokeLinecap="round"/>
    <path d="M-25-22q9-2 13-14t19-15m7-3q9-4 12 5" fill="none" stroke="#54784a" strokeWidth="5" strokeLinecap="round"/>
    <circle cx="-20" cy="-29" r="2.2" fill="#efd1a3"/><circle cx="12" cy="-53" r="2.1" fill="#eac9c5"/>
    <circle cx="-10" cy="-40" r="2" fill="#eac9c5"/><circle cx="22" cy="-52" r="1.7" fill="#efd1a3"/>
  </g>;
}
