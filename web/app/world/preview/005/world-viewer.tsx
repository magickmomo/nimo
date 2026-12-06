"use client";

import {useEffect,useRef,useState} from "react";
import type {GardenSnapshot,mountGarden} from "./garden-scene";

type DemoFrame = {snapshot:GardenSnapshot; label:string};
export default function WorldViewer({demo}:{demo?:DemoFrame[]}){
  const host=useRef<HTMLDivElement>(null);
  const scene=useRef<ReturnType<typeof mountGarden>|null>(null);
  const [frame,setFrame]=useState(0);
  const [liveData,setData]=useState<GardenSnapshot|null>(null);
  const data=demo?.[frame]?.snapshot??liveData;
  const [offline,setOffline]=useState(false);
  const [graphicsError,setGraphicsError]=useState(false);
  useEffect(()=>{
    if(demo) return;
    let stopped=false;
    let timer:ReturnType<typeof setTimeout>;
    let controller:AbortController;
    async function poll(){
      controller=new AbortController();
      try{
        const response=await fetch("/world/preview/005/snapshot",{cache:"no-store",signal:controller.signal});
        if(!response.ok) throw new Error();
        const next=await response.json() as GardenSnapshot;
        if(!stopped){setData(next);setOffline(false);}
      } catch {if(!stopped)setOffline(true);}
      if(!stopped)timer=setTimeout(poll,2000);
    }
    void poll();
    return ()=>{stopped=true;clearTimeout(timer);controller?.abort();};
  },[demo]);
  useEffect(()=>{
    let stopped=false;
    void import("./garden-scene").then(({mountGarden})=>{
      if(!stopped&&host.current){scene.current=mountGarden(host.current);if(latest.current)scene.current.update(latest.current);}
    }).catch(()=>{if(!stopped)setGraphicsError(true);});
    return ()=>{stopped=true;scene.current?.close();scene.current=null;};
  },[]);
  // Replay the latest snapshot as soon as WebGL has mounted, even if fetch won the race.
  const latest=useRef<GardenSnapshot|null>(null);
  useEffect(()=>{
    latest.current=data;
    if(data)scene.current?.update(data);
  },[data]);
  return <>
    {demo&&<div role="group" aria-label="Garden replay steps" style={{display:"flex",gap:8,margin:"12px 0",flexWrap:"wrap"}}>
      {demo.map(({label},i)=><button key={label} type="button" aria-pressed={frame===i} onClick={()=>setFrame(i)} style={{padding:"8px 12px",border:"1px solid #789371",borderRadius:999,background:frame===i?"#d4e0c6":"#f5f6ed",color:"#253926"}}>{label}</button>)}
    </div>}
    <div ref={host} role="img" aria-label="Three.js view of Nimo’s test garden" style={{height:"min(60vh, 520px)",minHeight:260,background:"#e2e8d8",borderRadius:16,overflow:"hidden"}}/>
    {graphicsError&&<p>WebGL isn’t available. Garden data is still shown below.</p>}
    {offline&&<p role="status">Preview server offline. {data?"Showing last known state.":"Start the local Worker to connect."}</p>}
    {data&&<p>Turn {data.version} · {data.coins} coins · {data.fullness}% full · {data.energy}% energy · {data.expansion.owned?"Expansion unlocked":"Expansion locked"}</p>}
  </>;
}
