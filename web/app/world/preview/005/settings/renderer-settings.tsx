"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {defaultRenderSettings,originalRenderSettings,loadRenderSettings,saveRenderSettings,type RenderSettings} from "../render-settings";

export default function RendererSettings(){
  const [settings,setSettings]=useState(defaultRenderSettings);
  const [storageError,setStorageError]=useState(false);
  useEffect(()=>{setSettings(loadRenderSettings());},[]);
  function changeSettings(patch:Partial<RenderSettings>){
    const next={...settings,...patch};
    setSettings(next);setStorageError(!saveRenderSettings(next));
  }
  return <section className="world-005-settings-page">
    <Link href="/world/preview/005">Back to garden</Link>
    <h1>Settings</h1>
    <h2>Rendering</h2>
    <p>Choose how the garden appears. Changes are saved in this browser.</p>
      <div className="world-005-render-settings" aria-label="Rendering settings">
        <div className="world-005-presets">
          <button type="button" onClick={()=>changeSettings(originalRenderSettings)}>Original</button>
          <button type="button" onClick={()=>changeSettings({pixelSize:3,antialias:true,flatShading:false,hardShadows:false})}>Old pixelated</button>
          <button type="button" onClick={()=>changeSettings({pixelSize:2,antialias:false,flatShading:false,hardShadows:false})}>Crisp</button>
          <button type="button" onClick={()=>changeSettings({pixelSize:3,antialias:false,flatShading:true,hardShadows:true})}>Retro</button>
        </div>
        <label>Pixel size <select value={settings.pixelSize} onChange={e=>changeSettings({pixelSize:Number(e.target.value)})}>{[1,2,3,4,5].map(size=><option key={size} value={size}>{size===1?"Off":size+"×"}</option>)}</select></label>
        <label><input type="checkbox" checked={settings.antialias} onChange={e=>changeSettings({antialias:e.target.checked})}/> Anti-aliasing</label>
        <label><input type="checkbox" checked={settings.flatShading} onChange={e=>changeSettings({flatShading:e.target.checked})}/> Flat shading</label>
        <label><input type="checkbox" checked={settings.hardShadows} onChange={e=>changeSettings({hardShadows:e.target.checked})}/> Hard shadows</label>
      </div>
    {storageError&&<p role="alert">Your browser could not save these settings.</p>}
    <p>Default: Crisp. These settings only affect the viewer.</p>
    <Link className="world-005-settings-link" href="/world/preview/005">View garden</Link>
  </section>;
}
