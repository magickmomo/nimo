"use client";

import {useEffect,useId,useRef,useState} from "react";
import type {WorldEvent} from "../../lib/world";
import {findGardenHighlight,highlightIsToday,previousGardenVisit,type HighlightEvent} from "./garden-highlight";
import "./garden-activity-pill.css";

const VISIT_KEY="nimo-garden-last-visit-v1";
const INTRO_KEY="nimo-garden-highlight-intro-v1";
const INTRO_MS=7000;
const gardenDateTime=new Intl.DateTimeFormat("en-GB",{
  timeZone:"Europe/London",day:"numeric",month:"short",hour:"numeric",minute:"2-digit",hour12:true,
});

export default function GardenActivityPill({label,activityLive,now,events,journalEvents,savedMilestone,markerApprovedAt,offline}:{
  label:string;activityLive:boolean;now:number;events:readonly WorldEvent[];
  journalEvents:readonly WorldEvent[];savedMilestone?:HighlightEvent|null;
  markerApprovedAt?:string|null;offline?:boolean;
}) {
  const [lastVisit,setLastVisit]=useState<number|null>(null);
  const [view,setView]=useState<"closed"|"intro"|"manual">("closed");
  const recorded=useRef(false);
  const introHandled=useRef(false);
  const root=useRef<HTMLDivElement>(null);
  const button=useRef<HTMLButtonElement>(null);
  const id=useId();
  const open=view!=="closed";

  useEffect(()=>{
    if(recorded.current)return;
    recorded.current=true;
    const visit=Date.now();
    try{
      setLastVisit(previousGardenVisit(localStorage.getItem(VISIT_KEY),visit));
      localStorage.setItem(VISIT_KEY,String(visit));
    }catch{/* The garden still works with local storage blocked. */}
  },[]);

  const highlight=findGardenHighlight(
    [...events,...journalEvents.slice(0,60),...(savedMilestone?[savedMilestone]:[])],
    now,lastVisit,markerApprovedAt,
  );
  const hasHighlight=Boolean(highlight);
  useEffect(()=>{
    if(!hasHighlight||introHandled.current)return;
    function introduce(){
      if(document.visibilityState!=="visible"||introHandled.current)return;
      introHandled.current=true;
      try{
        if(localStorage.getItem(INTRO_KEY))return;
        localStorage.setItem(INTRO_KEY,"1");
      }catch{/* Show once on this mount when storage is unavailable. */}
      setView("intro");
    }
    introduce();
    document.addEventListener("visibilitychange",introduce);
    return()=>document.removeEventListener("visibilitychange",introduce);
  },[hasHighlight]);

  useEffect(()=>{
    if(view!=="intro")return;
    const timer=window.setTimeout(()=>setView(current=>current==="intro"?"closed":current),INTRO_MS);
    return()=>window.clearTimeout(timer);
  },[view]);

  useEffect(()=>{
    if(!open)return;
    function outside(event:PointerEvent){
      if(event.target instanceof Node&&!root.current?.contains(event.target))setView("closed");
    }
    function onKey(event:KeyboardEvent){
      if(event.key==="Escape"&&root.current?.contains(document.activeElement)){
        event.stopPropagation();
        setView("closed");
        button.current?.focus();
      }
    }
    document.addEventListener("pointerdown",outside);
    document.addEventListener("keydown",onKey);
    return()=>{
      document.removeEventListener("pointerdown",outside);
      document.removeEventListener("keydown",onKey);
    };
  },[open]);

  return <div className="garden-activity-disclosure" ref={root}>
    <div role="status" className="garden-sr-only">{label}</div>
    <button className="nimo-activity-pill" ref={button} type="button" data-live={activityLive}
      aria-expanded={open} aria-controls={id} aria-label={`${label}. Garden highlight`}
      onClick={()=>{
        introHandled.current=true;
        setView(current=>current==="closed"?"manual":"closed");
      }}>
      <span className="nimo-activity-dot" aria-hidden="true"/><span>{label}</span>
      <svg className="garden-activity-chevron" aria-hidden="true" width="10" height="8" viewBox="0 0 10 8">
        <path d="M1 6 5 2l4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </button>
    <section id={id} className="garden-highlight-card" aria-label="Garden highlight" hidden={!open}>
      {highlight?<><p>{highlight.text}</p>
        <small>{offline?"Saved snapshot · ":highlight.newSinceVisit?"Since your last visit · ":""}
          {highlightIsToday(highlight.at,now)?"Today · ":""}
          <time dateTime={new Date(highlight.at).toISOString()}>{gardenDateTime.format(highlight.at)} UK</time>
        </small>
      </>:<p>No recent garden highlight yet.</p>}
    </section>
  </div>;
}
