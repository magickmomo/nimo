"use client";

import {useCallback,useState} from "react";
import WorldMessagesPanel from "../world-messages-panel";
import WorldMemoriesPanel from "../world-memories-panel";
import WorldNotesPanel from "../world-notes-panel";
import WorldRequestsPanel from "../world-requests-panel";
import type {Snapshot} from "../world-snapshot";
import {refreshRequestsBadgeEvent} from "../../admin-settings-link";

const panels=["Memories","Notes","Messages","Requests"] as const;
type Panel=(typeof panels)[number];

export default function SettingsOwnerTools({snapshot,onRefresh}:{
  snapshot:Snapshot|null;onRefresh:()=>Promise<void>;
}){
  const [active,setActive]=useState<Panel|null>(null);
  const close=useCallback(()=>setActive(null),[]);
  const onRequestsUpdated=useCallback(()=>window.dispatchEvent(new Event(refreshRequestsBadgeEvent)),[]);
  return <section className="world-card" aria-labelledby="owner-tools">
    <h2 id="owner-tools">Nimo’s workspace</h2>
    <p className="meta">Read his private notes, memories and messages, or review his requests.</p>
    <div className="voice-controls">{panels.map(name=>
      <button key={name} type="button" aria-haspopup="dialog" onClick={()=>setActive(name)}>{name}</button>
    )}</div>
    {active==="Memories"&&<WorldMemoriesPanel onClose={close}/>}
    {active==="Notes"&&<WorldNotesPanel notes={snapshot?.documents} offline={Boolean(snapshot?.offline)} onClose={close} onRefresh={onRefresh}/>}
    {active==="Messages"&&<WorldMessagesPanel onClose={close}/>}
    {active==="Requests"&&<WorldRequestsPanel onClose={close} onUpdated={onRequestsUpdated}/>}
  </section>;
}
