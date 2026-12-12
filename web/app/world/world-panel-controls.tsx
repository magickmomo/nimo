"use client";

import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import WorldMessagesPanel from "./world-messages-panel";
import WorldProjectsPanel from "./world-projects-panel";
import WorldWrittenJournal from "./world-written-journal";
import WorldOraclePanel from "./world-oracle-panel";

export default function WorldPanelControls({isOwner,sidebarVisible,mobilePanelOpen,opening,onReady,toggleSidebar,toggleMobilePanel,children}:{
  isOwner:boolean; sidebarVisible:boolean; mobilePanelOpen:boolean;
  opening:boolean; onReady:()=>void;
  toggleSidebar:()=>void; toggleMobilePanel:()=>void; children:ReactNode;
}) {
  const [messagesOpen,setMessagesOpen]=useState(false);
  const [projectsOpen,setProjectsOpen]=useState(false);
  const journalButton=useRef<HTMLButtonElement>(null);
  const [journalOpen,setJournalOpen]=useState(false);
  const [oracleOpen,setOracleOpen]=useState(false);
  const [oracleQuota,setOracleQuota]=useState<{remaining:number;limit:number}|null>(null);
  // Stable across the once-per-second clock renders: the dialog must not refocus.
  const closeMessages=useCallback(()=>setMessagesOpen(false),[]);
  const closeProjects=useCallback(()=>setProjectsOpen(false),[]);
  const closeJournal=useCallback(()=>{
    setJournalOpen(false);
    requestAnimationFrame(()=>journalButton.current?.focus());
  },[]);
  const closeOracle=useCallback(()=>setOracleOpen(false),[]);
  const refreshOracleQuota=useCallback(async (first=false)=>{
    if(!first&&document.visibilityState!=="visible")return;
    try{
      const response=await fetch("/api/world/oracle/quota",{cache:"no-store",signal:AbortSignal.timeout(7000)});
      if(!response.ok)throw Error("Quota unavailable");
      const body=await response.json() as {remaining:number;limit:number};
      if(!Number.isFinite(body.remaining)||body.limit!==3)throw Error("Invalid quota");
      setOracleQuota({remaining:Math.max(0,Math.min(3,body.remaining)),limit:3});
    }catch{setOracleQuota(null);}
  },[]);
  useEffect(()=>{
    void refreshOracleQuota(true).finally(onReady);
    const timer=window.setInterval(()=>{void refreshOracleQuota();},5*60_000);
    const onVisible=()=>{if(document.visibilityState==="visible")void refreshOracleQuota();};
    document.addEventListener("visibilitychange",onVisible);
    return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisible);};
  },[refreshOracleQuota,onReady]);
  return <>
      <div className="world-topbar" inert={opening}>
        <a className="world-messages-link" href="/artworks">Artworks</a>
        <button type="button" className="world-messages-link" ref={journalButton} aria-haspopup="dialog" onClick={()=>setJournalOpen(true)}>Journal</button>
        {isOwner&&<button type="button" className="world-messages-link" onClick={()=>setMessagesOpen(true)}>Messages</button>}
        <button type="button" className="world-messages-link" onClick={()=>{void refreshOracleQuota();setOracleOpen(true);}}>Oracle</button>
        {oracleQuota && <span className="world-oracle-quota" title={`Free Oracle questions remaining today: ${oracleQuota.remaining} of ${oracleQuota.limit}. Resets at midnight UTC.`} aria-label={`Free Oracle questions remaining today: ${oracleQuota.remaining} of ${oracleQuota.limit}`}>{oracleQuota.remaining}/{oracleQuota.limit}</span>}
        <button type="button" className="world-messages-link" onClick={()=>setProjectsOpen(true)}>Projects</button>
        <button type="button" className="world-messages-link world-sidebar-toggle" onClick={toggleSidebar} aria-expanded={sidebarVisible}>{sidebarVisible?"Hide activity log":"Show activity log"}</button>
        <button type="button" className="world-messages-link world-mobile-panel-toggle" onClick={toggleMobilePanel} aria-expanded={mobilePanelOpen}>{mobilePanelOpen?"Close activity log":"Activity log"}</button>
      </div>
      {children}
      {isOwner&&messagesOpen&&<WorldMessagesPanel onClose={closeMessages}/>}
      {projectsOpen && <WorldProjectsPanel onClose={closeProjects}/>}
      {journalOpen && <WorldWrittenJournal onClose={closeJournal}/>}
      {oracleOpen && <WorldOraclePanel onClose={closeOracle}/>}
  </>;
}
