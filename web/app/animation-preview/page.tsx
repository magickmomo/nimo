"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import WorldStage from "../world/world-stage";
import type {Snapshot} from "../world/world-snapshot";
import "../world/world.css";

const modes=[["walk","Walk around bench"],["idle","Idle / blink"],["think","Think"],["rest","Sit"],["sleep","Sleep"]] as const;
type Pose=(typeof modes)[number][0];

export default function AnimationPreview(){
  const [mode,setMode]=useState<Pose>("idle");
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [clock,setClock]=useState(Date.now());
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const requestNumber=useRef(0);
  const noop=useCallback(()=>{},[]);
  const choose=useCallback(async(pose:Pose)=>{
    const n=++requestNumber.current;
    setError("");setLoading(true);
    try{
      const response=await fetch("/api/animation-preview?pose="+pose,{cache:"no-store"});
      if(!response.ok)throw new Error("Preview unavailable. Try again.");
      const data=await response.json() as Snapshot;
      if(n===requestNumber.current){setClock(Date.now());setMode(pose);setSnapshot(data);}
    }catch(e){if(n===requestNumber.current)setError(e instanceof Error?e.message:"Preview unavailable.");}
    finally{if(n===requestNumber.current)setLoading(false);}
  },[]);
  useEffect(()=>{
    void choose("idle");
    const timer=window.setInterval(()=>setClock(Date.now()),1000);
    return()=>window.clearInterval(timer);
  },[choose]);
  return <div className="world-page world-dashboard">
    <section style={{position:"relative",zIndex:5,flex:"0 0 auto",padding:".75rem 1rem",background:"#222824"}} aria-label="Animation preview controls">
      <strong>Nimo animation preview</strong>
      <p style={{margin:".3rem 0 .55rem"}}>Test poses below. This is a separate test garden, not live Nimo.</p>
      <div className="nimo-map-actions" style={{display:"flex",flexWrap:"wrap",gap:".35rem"}}>
        {modes.map(([pose,label])=><button type="button" key={pose} aria-pressed={mode===pose} onClick={()=>void choose(pose)}>{label}</button>)}
      </div>
      {error&&<p role="alert">{error}</p>}
      {loading&&!snapshot&&<p role="status">Loading preview…</p>}
    </section>
    {snapshot&&<div className="world-layout is-sidebar-collapsed"><div className="world-main">
      <WorldStage data={snapshot} isOwner={false} clock={clock} activityLive={true} onMapReady={noop} journalEvents={[]}/>
    </div></div>}
  </div>;
}
