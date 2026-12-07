"use client";

import {useState} from "react";
import "./world.css";
import "./world-artworks.css";
import WorldStage from "./world-stage";
import WorldDetailsDrawer from "./world-details-drawer";
import WorldJournalPanel, {useWorldJournal} from "./world-journal-panel";
import WorldPanelControls from "./world-panel-controls";
import {useWorldSnapshot} from "./use-world-snapshot";

export default function World() {
  const {data,isOwner,initialLoading,pendingRequests,refreshRequestCount,error,refresh,retry,clock,
    settingRate,changeRate}=useWorldSnapshot();
  const journal=useWorldJournal(isOwner);
  const [sidebarVisible,setSidebarVisible]=useState(true);
  const [mobilePanelOpen,setMobilePanelOpen]=useState(false);
  const [detailsOpen,setDetailsOpen]=useState(false);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  return (
    <div className="world-page world-dashboard">
      <WorldPanelControls data={data} isOwner={isOwner} pendingRequests={pendingRequests} refresh={refresh}
        refreshRequestCount={refreshRequestCount} detailsOpen={detailsOpen} sidebarVisible={sidebarVisible}
        mobilePanelOpen={mobilePanelOpen} toggleDetails={()=>setDetailsOpen(value=>!value)}
        toggleSidebar={()=>setSidebarVisible(value=>!value)} toggleMobilePanel={()=>setMobilePanelOpen(value=>!value)}>
        {error && <div className="world-warning" role="status">{error}</div>}
        {data?.offline && <div className="world-warning world-offline-warning" role="status">
          <strong>Offline snapshot.</strong> Nimo's database is unavailable. You're viewing his last saved world
          {data.cachedAt ? " from "+new Date(data.cachedAt).toLocaleString() : ""}.
          His position, meters and actions aren't updating. Live updates resume when the database recovers.
        </div>}
      </WorldPanelControls>
      {initialLoading && !data ? <section className="world-loading" role="status" aria-live="polite">
        <span className="world-loading-spinner" aria-hidden="true"/>
        <strong>Loading Nimo’s Garden…</strong>
        <p className="meta">Fetching his latest position and state.</p>
      </section> : !data ? <section className="world-card" role="status">Unable to load Nimo’s Garden. <button type="button" onClick={retry}>Retry</button></section> : <div className={`world-layout${sidebarVisible?"":" is-sidebar-collapsed"}`}>
        <div className="world-main">
          <WorldStage data={data} isOwner={isOwner} clock={clock} activityLive={!error&&!data.offline} selectedObjectId={selectedObjectId}
            onSelectObject={id=>{setSelectedObjectId(id);setDetailsOpen(true);}}/>
          <WorldDetailsDrawer data={data} isOwner={isOwner} selectedObjectId={selectedObjectId} open={detailsOpen}
            onClose={()=>setDetailsOpen(false)} clock={clock} settingRate={settingRate} changeRate={changeRate}/>
        </div>
        <WorldJournalPanel data={data} isOwner={isOwner} mobilePanelOpen={mobilePanelOpen}
          onClose={()=>setMobilePanelOpen(false)} refresh={refresh} journal={journal}/>
      </div>}
    </div>
  );
}
