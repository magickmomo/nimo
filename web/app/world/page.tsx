"use client";

import {useCallback,useEffect,useState} from "react";
import "./world.css";
import "./world-artworks.css";
import WorldStage from "./world-stage";
import WorldJournalPanel, {useWorldJournal} from "./world-journal-panel";
import WorldPanelControls from "./world-panel-controls";
import {useWorldSnapshot} from "./use-world-snapshot";

export default function World() {
  const {data,isOwner,accountReady,initialLoading,error,refresh,retry,clock}=useWorldSnapshot();
  const journal=useWorldJournal(isOwner,data?.offline?undefined:data?.events);
  const [sidebarVisible,setSidebarVisible]=useState(true);
  const [mobilePanelOpen,setMobilePanelOpen]=useState(false);
  const [controlsReady,setControlsReady]=useState(false);
  const [mapReady,setMapReady]=useState(false);
  const [opened,setOpened]=useState(false);
  const onControlsReady=useCallback(()=>setControlsReady(true),[]);
  const onMapReady=useCallback(()=>setMapReady(true),[]);
  const settled=!initialLoading&&accountReady&&controlsReady&&(!data||(mapReady&&journal.firstPageReady));
  const opening=!opened&&!settled;
  useEffect(()=>{if(settled)setOpened(true);},[settled]);
  function retryOpening(){setOpened(false);setMapReady(false);retry();}
  return (
    <div className="world-page world-dashboard" data-opening={opening}>
      {opening&&<section className="garden-opening-screen" role="status" aria-live="polite">
        <span className="world-loading-spinner" aria-hidden="true"/>
        <strong>Loading Nimo’s Garden…</strong>
      </section>}
      <WorldPanelControls isOwner={isOwner} opening={opening} onReady={onControlsReady} sidebarVisible={sidebarVisible} mobilePanelOpen={mobilePanelOpen}
        toggleSidebar={()=>setSidebarVisible(value=>!value)} toggleMobilePanel={()=>setMobilePanelOpen(value=>!value)}>
        {error && <div className="world-warning" role="status">{error}</div>}
        {data?.offline && <div className="world-warning world-offline-warning" role="status">
          <strong>Offline snapshot.</strong> Nimo's database is unavailable. You're viewing his last saved world
          {data.cachedAt ? " from "+new Date(data.cachedAt).toLocaleString() : ""}.
          His position, meters and actions aren't updating. Live updates resume when the database recovers.
        </div>}
      </WorldPanelControls>
      {!data ? !initialLoading&&<section className="world-card" inert={opening} role="status">
        Unable to load Nimo’s Garden. <button type="button" onClick={retryOpening}>Retry</button>
      </section> : <div inert={opening} className={`world-layout${sidebarVisible?"":" is-sidebar-collapsed"}`}>
        <div className="world-main">
          <WorldStage data={data} isOwner={isOwner} clock={clock} onMapReady={onMapReady} activityLive={!error&&!data.offline} journalEvents={journal.journalEvents}/>
        </div>
        <WorldJournalPanel clock={clock} data={data} isOwner={isOwner} mobilePanelOpen={mobilePanelOpen}
          onClose={()=>setMobilePanelOpen(false)} refresh={refresh} journal={journal}/>
      </div>}
    </div>
  );
}
