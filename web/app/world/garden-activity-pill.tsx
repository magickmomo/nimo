"use client";

import {useEffect,useId,useRef,useState} from "react";
import type {WorldEvent} from "../../lib/world";
import {findGardenHighlight,previousGardenVisit} from "./garden-highlight";
import "./garden-activity-pill.css";

const VISIT_KEY="nimo-garden-last-visit-v1";
const gardenTime=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",hour:"numeric",minute:"2-digit",hour12:true});

export default function GardenActivityPill({label,activityLive,now,events,journalEvents,markerApprovedAt,offline}:{
  label:string;activityLive:boolean;now:number;events:readonly WorldEvent[];
  journalEvents:readonly WorldEvent[];markerApprovedAt?:string|null;offline?:boolean;
}) {
  const [open,setOpen]=useState(false);
  const [lastVisit,setLastVisit]=useState<number|null>(null);
  const recorded=useRef(false);
  const root=useRef<HTMLDivElement>(null);
  const button=useRef<HTMLButtonElement>(null);
  const id=useId();
  useEffect(()=>{
    if(recorded.current)return;
    recorded.current=true;
    const visit=Date.now();
    try{
      setLastVisit(previousGardenVisit(localStorage.getItem(VISIT_KEY),visit));
      localStorage.setItem(VISIT_KEY,String(visit));
    }catch{/* The garden still works with local storage blocked. */}
  },[]);

  useEffect(()=>{
    if(!open)return;
    function outside(event:PointerEvent){
      if(event.target instanceof Node&&!root.current?.contains(event.target))setOpen(false);
    }
    function onKey(event:KeyboardEvent){
      if(event.key==="Escape"&&root.current?.contains(document.activeElement)){
        event.stopPropagation();
        setOpen(false);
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

  const highlight=open?findGardenHighlight(
    [...events,...journalEvents.slice(0,60)],now,lastVisit,markerApprovedAt,
  ):null;

  return <div className="garden-activity-disclosure" ref={root}>
    <div role="status" className="garden-sr-only">{label}</div>
    <button className="nimo-activity-pill" ref={button} type="button" data-live={activityLive}
      aria-expanded={open} aria-controls={id} aria-label={`${label}. Today in the Garden`}
      onClick={()=>setOpen(value=>!value)}>
      <span className="nimo-activity-dot" aria-hidden="true"/>
      <span>{label}</span>
      <svg className="garden-activity-chevron" aria-hidden="true" width="10" height="8" viewBox="0 0 10 8">
        <path d="M1 6 5 2l4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </button>
    <section className="garden-highlight-card" id={id} hidden={!open} aria-labelledby={id+"-title"}>
      <h2 id={id+"-title"}>Today in the Garden</h2>
      {highlight?<p>{highlight.text}</p>:<p>{offline?"No highlight in the saved snapshot.":"No highlight in the recent journal yet."}</p>}
      {highlight&&<small>
        {offline?"From the saved snapshot · ":highlight.newSinceVisit?"Since your last visit · ":""}
        <time dateTime={new Date(highlight.at).toISOString()}>{gardenTime.format(highlight.at)} UK</time>
      </small>}
    </section>
  </div>;
}
