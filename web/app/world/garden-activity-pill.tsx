"use client";

import {useEffect,useRef,useState} from "react";
import type {WorldEvent} from "../../lib/world";
import {findGardenHighlight,highlightIsToday,previousGardenVisit,type HighlightEvent} from "./garden-highlight";
import "./garden-activity-pill.css";

const VISIT_KEY="nimo-garden-last-visit-v1";
const gardenDateTime=new Intl.DateTimeFormat("en-GB",{
  timeZone:"Europe/London",day:"numeric",month:"short",hour:"numeric",minute:"2-digit",hour12:true,
});

export default function GardenActivityPill({label,activityLive,now,events,journalEvents,savedMilestone,markerApprovedAt,offline}:{
  label:string;activityLive:boolean;now:number;events:readonly WorldEvent[];
  journalEvents:readonly WorldEvent[];savedMilestone?:HighlightEvent|null;
  markerApprovedAt?:string|null;offline?:boolean;
}) {
  const [lastVisit,setLastVisit]=useState<number|null>(null);
  const recorded=useRef(false);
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
  return <div className="garden-activity-disclosure">
    {highlight&&<section className="garden-highlight-card" aria-label="Garden highlight">
      <p>{highlight.text}</p>
      <small>{offline?"Saved snapshot · ":highlight.newSinceVisit?"Since your last visit · ":""}
        {highlightIsToday(highlight.at,now)?"Today · ":""}
        <time dateTime={new Date(highlight.at).toISOString()}>{gardenDateTime.format(highlight.at)} UK</time>
      </small>
    </section>}
    <div role="status" className="nimo-activity-pill" data-live={activityLive}>
      <span className="nimo-activity-dot" aria-hidden="true"/><span>{label}</span>
    </div>
  </div>;
}
