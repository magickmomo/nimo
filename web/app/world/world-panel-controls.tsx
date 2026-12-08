"use client";

import {useCallback,useEffect,useState,type ReactNode} from "react";
import WorldMessagesPanel from "./world-messages-panel";
import WorldMemoriesPanel from "./world-memories-panel";
import WorldRequestsPanel from "./world-requests-panel";
import WorldProjectsPanel from "./world-projects-panel";
import WorldOraclePanel from "./world-oracle-panel";
import WorldNotesPanel from "./world-notes-panel";
import type {Snapshot} from "./world-snapshot";

export default function WorldPanelControls({data,isOwner,pendingRequests,refresh,refreshRequestCount,
  detailsOpen,sidebarVisible,mobilePanelOpen,toggleDetails,toggleSidebar,toggleMobilePanel,children}:{
  data:Snapshot|null; isOwner:boolean; pendingRequests:number;
  refresh:()=>Promise<void>; refreshRequestCount:()=>Promise<void>;
  detailsOpen:boolean; sidebarVisible:boolean; mobilePanelOpen:boolean;
  toggleDetails:()=>void; toggleSidebar:()=>void; toggleMobilePanel:()=>void; children:ReactNode;
}) {
  const [messagesOpen,setMessagesOpen]=useState(false);
  const [memoriesOpen,setMemoriesOpen]=useState(false);
  const [notesOpen,setNotesOpen]=useState(false);
  const [requestsOpen,setRequestsOpen]=useState(false);
  const [projectsOpen,setProjectsOpen]=useState(false);
  const [oracleOpen,setOracleOpen]=useState(false);
  const [oracleQuota,setOracleQuota]=useState<{remaining:number;limit:number}|null>(null);
  // Stable across the once-per-second clock renders: the dialog must not refocus.
  const closeMessages=useCallback(()=>setMessagesOpen(false),[]);
  const closeMemories=useCallback(()=>setMemoriesOpen(false),[]);
  const closeNotes=useCallback(()=>setNotesOpen(false),[]);
  const closeRequests=useCallback(()=>setRequestsOpen(false),[]);
  const closeProjects=useCallback(()=>setProjectsOpen(false),[]);
  const closeOracle=useCallback(()=>setOracleOpen(false),[]);
  const refreshOracleQuota=useCallback(async()=>{
    if(document.visibilityState!=="visible")return;
    try{
      const response=await fetch("/api/world/oracle/quota",{cache:"no-store"});
      if(!response.ok)throw Error("Quota unavailable");
      const body=await response.json() as {remaining:number;limit:number};
      if(!Number.isFinite(body.remaining)||body.limit!==3)throw Error("Invalid quota");
      setOracleQuota({remaining:Math.max(0,Math.min(3,body.remaining)),limit:3});
    }catch{setOracleQuota(null);}
  },[]);
  useEffect(()=>{
    void refreshOracleQuota();
    const timer=window.setInterval(()=>{void refreshOracleQuota();},5*60_000);
    const onVisible=()=>{if(document.visibilityState==="visible")void refreshOracleQuota();};
    document.addEventListener("visibilitychange",onVisible);
    return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisible);};
  },[refreshOracleQuota]);
  return <>
      <div className="world-topbar">
        {isOwner && <button type="button" className="world-messages-link" onClick={()=>setMemoriesOpen(true)}>Memories</button>}
        {isOwner && <button type="button" className="world-messages-link" onClick={()=>{setNotesOpen(true);void refresh();}}>Notes</button>}
        {isOwner && <button type="button" className="world-messages-link" onClick={()=>setMessagesOpen(true)}>Messages</button>}
        {isOwner && <button type="button" className="world-messages-link" onClick={()=>setRequestsOpen(true)}>Requests {pendingRequests>0&&<span className="nimo-unread-count" aria-label={pendingRequests+" pending requests"}>{pendingRequests}</span>}</button>}
        <button type="button" className="world-messages-link" onClick={()=>setProjectsOpen(true)}>Projects</button>
        <a className="world-messages-link" href="/artworks">Artworks</a>
        <button type="button" className="world-messages-link" onClick={()=>{void refreshOracleQuota();setOracleOpen(true);}}>Oracle</button>
        {oracleQuota && <span className="world-oracle-quota" title={`Free Oracle questions remaining today: ${oracleQuota.remaining} of ${oracleQuota.limit}. Resets at midnight UTC.`} aria-label={`Free Oracle questions remaining today: ${oracleQuota.remaining} of ${oracleQuota.limit}`}>{oracleQuota.remaining}/{oracleQuota.limit}</span>}
        {isOwner&&<button type="button" className="world-messages-link world-details-toggle" onClick={toggleDetails} aria-expanded={detailsOpen}>Diagnostics</button>}
        <button type="button" className="world-messages-link world-sidebar-toggle" onClick={toggleSidebar} aria-expanded={sidebarVisible}>{sidebarVisible?"Hide journal":"Show journal"}</button>
        <button type="button" className="world-messages-link world-mobile-panel-toggle" onClick={toggleMobilePanel} aria-expanded={mobilePanelOpen}>{mobilePanelOpen?"Close journal":"Journal & status"}</button>
      </div>
      {children}
      {isOwner && messagesOpen && <WorldMessagesPanel onClose={closeMessages}/>}
      {isOwner && memoriesOpen && <WorldMemoriesPanel onClose={closeMemories}/>}
      {isOwner && notesOpen && <WorldNotesPanel notes={data?.documents} offline={Boolean(data?.offline)} onClose={closeNotes} onRefresh={refresh}/>}
      {isOwner && requestsOpen && <WorldRequestsPanel onClose={closeRequests} onUpdated={refreshRequestCount}/>}
      {projectsOpen && <WorldProjectsPanel onClose={closeProjects}/>}
      {oracleOpen && <WorldOraclePanel onClose={closeOracle}/>}
  </>;
}
