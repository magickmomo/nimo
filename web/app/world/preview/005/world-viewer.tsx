"use client";

import {useEffect,useRef,useState} from "react";
import type {GardenSnapshot,mountGarden} from "./garden-scene";
import {defaultRenderSettings,type RenderSettings} from "./render-settings";

export default function WorldViewer(){
  const host=useRef<HTMLDivElement>(null);
  const scene=useRef<ReturnType<typeof mountGarden>|null>(null);
  const [data,setData]=useState<GardenSnapshot|null>(null);
  const [offline,setOffline]=useState(false);
  const [graphicsError,setGraphicsError]=useState(false);
  const [settings,setSettings]=useState(defaultRenderSettings);
  const settingsRef=useRef(defaultRenderSettings);
  function changeSettings(patch:Partial<RenderSettings>){
    const next={...settingsRef.current,...patch};
    settingsRef.current=next;setSettings(next);
    try{scene.current?.setRenderSettings(next);}catch{setGraphicsError(true);}
  }
  useEffect(()=>{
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
  },[]);
  useEffect(()=>{
    let stopped=false;
    void import("./garden-scene").then(({mountGarden})=>{
      if(!stopped&&host.current){scene.current=mountGarden(host.current);scene.current.setRenderSettings(settingsRef.current);if(latest.current)scene.current.update(latest.current);}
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
    <div ref={host} role="img" aria-label="Three.js view of Nimo’s test garden" className="world-005-scene"/>
    <div className="world-005-overlay">
      {!graphicsError&&<div className="world-005-render-settings" aria-label="Rendering settings">
        <div className="world-005-presets">
          <button type="button" onClick={()=>changeSettings(defaultRenderSettings)}>Original</button>
          <button type="button" onClick={()=>changeSettings({pixelSize:3,antialias:true,flatShading:false,hardShadows:false})}>Old pixelated</button>
          <button type="button" onClick={()=>changeSettings({pixelSize:2,antialias:false,flatShading:false,hardShadows:false})}>Crisp</button>
          <button type="button" onClick={()=>changeSettings({pixelSize:3,antialias:false,flatShading:true,hardShadows:true})}>Retro</button>
        </div>
        <label>Pixel size <select value={settings.pixelSize} onChange={e=>changeSettings({pixelSize:Number(e.target.value)})}>{[1,2,3,4,5].map(size=><option key={size} value={size}>{size===1?"Off":size+"×"}</option>)}</select></label>
        <label><input type="checkbox" checked={settings.antialias} onChange={e=>changeSettings({antialias:e.target.checked})}/> Anti-aliasing</label>
        <label><input type="checkbox" checked={settings.flatShading} onChange={e=>changeSettings({flatShading:e.target.checked})}/> Flat shading</label>
        <label><input type="checkbox" checked={settings.hardShadows} onChange={e=>changeSettings({hardShadows:e.target.checked})}/> Hard shadows</label>
      </div>}
      {graphicsError&&<p>WebGL isn’t available. Garden data is still shown below.</p>}
      {offline&&<p role="status">Preview server offline. {data?"Showing last known state.":"Waiting to connect."}</p>}
      {data&&<p>Turn {data.version} · {data.coins} coins · {data.fullness}% full · {data.energy}% energy · {data.expansion.owned?"Expansion unlocked":"Expansion locked"}</p>}
    </div>
  </>;
}
