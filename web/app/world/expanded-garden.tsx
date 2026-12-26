"use client";
import {useEffect} from "react";
import {gardenMapForParcels,ownedTile} from "../../../shared/world-model/land-parcels";
import type {Snapshot} from "./world-snapshot";
export default function ExpandedGarden({data,onReady}:{data:Snapshot;onReady:()=>void}){
 const land=data.land??[],map=gardenMapForParcels(land);
 const east=land.some(p=>p.direction==="east"),south=land.some(p=>p.direction==="south");
 const width=east?32:16,height=south?32:16;
 useEffect(()=>{onReady();},[onReady]);
 return <section aria-label="Expanded garden" style={{width:"min(100%, 850px)",margin:"auto",padding:"1rem"}}>
 <svg viewBox={`0 0 ${width*24} ${height*24}`} role="img" aria-label="Nimo’s garden and newly acquired land" style={{width:"100%",height:"auto",maxHeight:"72vh"}}>
 {Array.from({length:width*height},(_,i)=>{
 const x=i%width,y=Math.floor(i/width),p={x,y};
 if(!ownedTile(p,land))return null;
 const o=map.objectAt(p),flower=data.wildflowers?.patches.find(f=>f.x===x&&f.y===y),plot=data.garden?.plots.find(f=>f.x===x&&f.y===y);
 const fill=plot?plot.stage==="empty"?"#997651":"#67904e":o?.kind==="rock"?"#a6a49a":o?.kind==="tree"||o?.kind==="shrub"?"#38694a":o?"#b49c75":(x+y)%2?"#a9c68b":"#a0bd83";
 return <g key={i}><rect x={x*24} y={y*24} width="24" height="24" fill={fill} stroke="#ffffff20"><title>{`${o?.id??(flower?flower.id:"Grass")} (${x+1},${y+1})${plot?" — "+plot.stage:""}`}</title></rect>
 {flower&&<circle cx={x*24+12} cy={y*24+12} r="4" fill="#e6c177"/>}</g>;
 })}
 {east&&<path d="M384 0V384" stroke="#fff" strokeDasharray="5 4" opacity=".65"/>}
 {south&&<path d="M0 384H384" stroke="#fff" strokeDasharray="5 4" opacity=".65"/>}
 {data.position&&<g><circle cx={data.position.x*24+12} cy={data.position.y*24+12} r="9" fill="#f0d5a3" stroke="#443d30" strokeWidth="2"/><title>Nimo</title></g>}
 </svg><p style={{textAlign:"center",fontSize:12}}>Original garden · {east?"East":"South"} meadow — 512 owned tiles · green: vegetation · brown: allotments · gold: Nimo</p>
 </section>;
}
