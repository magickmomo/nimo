"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import type {WorldEvent} from "../../lib/world";
import {groupJournalEvents} from "../../lib/world-journal";
import {DEFAULT_JOURNAL_WINDOW,journalActivityInWindow,journalFeedMissedEvents,mergeJournalActivity,type JournalWindow} from "../../lib/live-journal";
import {getBudgetPause,type Snapshot} from "./world-snapshot";

const WORLD_004 = process.env.NEXT_PUBLIC_WORLD_004 === "true";
type ExperimentStatus = {
  start:string;stop:string;enabled:boolean;maxDecisions:number;decisions:number;
  traceCounts:Record<string,number>;
  usage:{calls:number;inputTokens:number;cachedInputTokens:number;outputTokens:number};
  tracesTruncated:boolean;
  manualAutonomousEnabled?:boolean;
  recentOutcomes?:{at:string;action:string|null;text:string}[];
};
type JournalResult={events:WorldEvent[];hasMore:boolean;nextCursor:number|null;until:string;window:JournalWindow};

// Start history independently of the snapshot; a slow or failed map request does
// not block the first journal page. Keep filter and export state across refreshes.
export function useWorldJournal(isOwner:boolean,liveEvents:readonly WorldEvent[]|undefined) {
  const [exporting, setExporting] = useState(false);
  const [exportLoginRequired,setExportLoginRequired]=useState(false);
  const [exportToken,setExportToken]=useState("");
  const [exportError,setExportError]=useState("");
  const [archiveDate,setArchiveDate]=useState(()=>new Date().toISOString().slice(0,10));
  const [pendingExportPath,setPendingExportPath]=useState("/api/world/export");
  const [journalWindow,setJournalWindow]=useState<JournalWindow>(DEFAULT_JOURNAL_WINDOW);
  const [journalEvents,setJournalEvents]=useState<WorldEvent[]>([]);
  const [liveTail,setLiveTail]=useState<readonly WorldEvent[]>([]);
  const lastLive=useRef<readonly WorldEvent[]>([]);
  const [journalCursor,setJournalCursor]=useState<number|null>(null);
  const [journalUntil,setJournalUntil]=useState<string|null>(null);
  const [journalHasMore,setJournalHasMore]=useState(false);
  const [firstPageReady,setFirstPageReady]=useState(false);
  const [journalLoading,setJournalLoading]=useState(false);
  const [journalError,setJournalError]=useState("");
  const [experiment,setExperiment]=useState<ExperimentStatus|null>(null);
  const [experimentError,setExperimentError]=useState("");
  const journalRequest=useRef(0);
  async function loadJournal(range:JournalWindow,older=false) {
    if(older && (journalLoading || !journalHasMore || journalCursor===null || journalUntil===null))return;
    const requestId=++journalRequest.current;
    setJournalLoading(true);
    setJournalError("");
    const params=new URLSearchParams({window:range});
    if(older&&journalCursor!==null&&journalUntil){
      params.set("before",String(journalCursor));
      params.set("until",journalUntil);
    }
    try{
      const response=await fetch("/api/world/journal?"+params.toString(),{cache:"no-store",signal:AbortSignal.timeout(7000)});
      const body=await response.json() as Partial<JournalResult>&{error?:string};
      if(!response.ok)throw Error(body.error||"Could not load journal");
      if(requestId!==journalRequest.current)return;
      const entries=body.events??[];
      setJournalEvents(previous=>older?[...mergeJournalActivity(previous,entries)]:entries);
      setJournalCursor(body.nextCursor??null);
      setJournalUntil(body.until??null);
      setJournalHasMore(Boolean(body.hasMore));
    }catch(err){
      if(requestId===journalRequest.current)setJournalError(err instanceof Error?err.message:"Could not load journal");
    }finally{
      if(requestId===journalRequest.current){setJournalLoading(false);setFirstPageReady(true);}
    }
  }

  useEffect(()=>{
    // On-demand history is independent of the lightweight dashboard refresh.
    void loadJournal(journalWindow);
    // A new range starts a fresh anchored pagination session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[journalWindow]);

  useEffect(()=>{
    if(!liveEvents?.length)return;
    const previous=lastLive.current;
    if(previous[0]&&liveEvents[0].id<=previous[0].id)return;
    lastLive.current=liveEvents;
    setLiveTail(current=>mergeJournalActivity(current,liveEvents));
    if(journalFeedMissedEvents(previous,liveEvents))void loadJournal(journalWindow);
    // The existing 10-second live snapshot supplies new public events.
    // Do not restart the journal request on clock ticks or routine polls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[liveEvents]);

  useEffect(()=>{
    if(!WORLD_004 || !isOwner)return;
    let active=true;
    async function poll(){
      if(document.visibilityState!=="visible")return;
      try{
        const response=await fetch("/api/world/experiment",{cache:"no-store"});
        const body=await response.json() as ExperimentStatus & {error?:string};
        if(!response.ok)throw Error(body.error||"Experiment status unavailable");
        if(active){setExperiment(body);setExperimentError("");}
      }catch(error){if(active)setExperimentError(error instanceof Error?error.message:"Experiment status unavailable");}
    }
    void poll();
    const timer=window.setInterval(()=>{void poll();},60000);
    return()=>{active=false;window.clearInterval(timer);};
  },[isOwner]);
  async function exportWorld(path="/api/world/export") {
    if(exporting)return;
    setExporting(true);
    setExportError("");
    setPendingExportPath(path);
    try{
      const response=await fetch(path,{cache:"no-store"});
      if(response.status===401){
        setExportLoginRequired(true);
        setExportError("Please sign in once with your owner token to download the world log.");
        return;
      }
      if(!response.ok){
        const body=await response.json().catch(()=>({})) as {error?:string};
        throw Error(body.error||`Export failed (HTTP ${response.status})`);
      }
      const blob=await response.blob();
      if(!blob.size)throw Error("The export returned an empty file.");
      const url=URL.createObjectURL(blob);
      const link=document.createElement("a");
      link.href=url;
      link.download=path.includes("/archive/day?date=")?"nimo-"+archiveDate+".json":(path.includes("/archive/")?"nimo-latest-completed-24h-":"nimo-world-")+new Date().toISOString().replace(/[:.]/g,"-")+".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
      setExportLoginRequired(false);
    }catch(err){
      setExportError(err instanceof Error?err.message:"World export failed");
    }finally{
      setExporting(false);
    }
  }

  async function signInForExport(event:React.FormEvent) {
    event.preventDefault();
    if(!exportToken.trim()||exporting)return;
    setExporting(true);
    setExportError("");
    try{
      const response=await fetch("/api/world/session",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({token:exportToken}),
      });
      const body=await response.json() as {error?:string};
      if(!response.ok)throw Error(body.error||"Owner sign-in failed");
      setExportToken("");
      setExportLoginRequired(false);
    }catch(err){
      setExportError(err instanceof Error?err.message:"Owner sign-in failed");
      setExporting(false);
      return;
    }
    setExporting(false);
    // The session cookie is set in the completed sign-in response.
    await exportWorld(pendingExportPath);
  }
  return {firstPageReady,archiveDate,setArchiveDate,journalWindow,setJournalWindow,journalEvents,liveTail,journalLoading,journalError,
    journalHasMore,loadJournal,experiment,experimentError,exporting,exportLoginRequired,exportToken,
    setExportToken,exportError,exportWorld,signInForExport};
}

export default function WorldJournalPanel({data,isOwner,mobilePanelOpen,onClose,refresh,journal,clock}:{
  data:Snapshot; isOwner:boolean; mobilePanelOpen:boolean; onClose:()=>void; refresh:()=>Promise<void>;
  journal:ReturnType<typeof useWorldJournal>; clock:number;
}) {
  const {archiveDate,setArchiveDate,journalWindow,setJournalWindow,journalEvents,liveTail,journalLoading,journalError,
    journalHasMore,loadJournal,experiment,experimentError,exporting,exportLoginRequired,exportToken,
    setExportToken,exportError,exportWorld,signInForExport}=journal;
  const state=data.world.state;
  const {pause,pauseLabel}=getBudgetPause(state);
  const minute=Math.floor(clock/60_000)*60_000;
  const visibleLog=useMemo(()=>{
    if(data.offline&&!journalEvents.length)return data.events??[];
    return journalActivityInWindow(mergeJournalActivity(journalEvents,liveTail),journalWindow,minute);
  },[data.offline,data.events,journalEvents,liveTail,journalWindow,minute]);
  const groupedLog=useMemo(()=>groupJournalEvents(visibleLog),[visibleLog]);
  return (
      <aside className={`world-sidebar${mobilePanelOpen?" is-mobile-open":""}`} aria-label="World status and activity log">
        <div className="world-sidebar-mobile-head"><strong>Nimo’s activity log</strong><button type="button" onClick={onClose}>Close</button></div>
      {state && <div className="world-status-meta">
            <div className="world-status-meta-item"><strong>Activity</strong><span>{state.currentActivity}</span></div>
            <div className="world-status-meta-item"><strong>Goal</strong><span>{state.currentGoal || "Not yet formed"}</span></div>
            <div className="world-status-meta-item"><strong>Status</strong>
              <span>{data?.offline ? "Offline" : (data?.scheduledAsleep === true || data?.autonomousEnabled === false) ? "Sleeping" : pause ? pauseLabel : "Awake"} · Decision #{state.tickCount}</span>
            </div>
      </div>}

      {WORLD_004 && isOwner && <section className="world-card" aria-label="World 004 experiment diagnostics">
        <h2>World 004 experiment</h2>
        {experiment ? <>
          <p><strong>{experiment.decisions} / {experiment.maxDecisions} decisions</strong> · {new Date(experiment.start).toLocaleString()}–{new Date(experiment.stop).toLocaleTimeString()}</p>
          <p className="meta">Model calls: {experiment.usage.calls} · Input: {experiment.usage.inputTokens.toLocaleString()} tokens · Output: {experiment.usage.outputTokens.toLocaleString()} tokens · Failed traces: {Object.entries(experiment.traceCounts).filter(([name])=>name.endsWith(":failed")).reduce((total,[,count])=>total+count,0)}{experiment.tracesTruncated?" (trace summary truncated)":""}</p>
          <p className="meta">Worker configured: {experiment.enabled?"yes":"no"} · Owner control: {experiment.manualAutonomousEnabled?"awake":"paused"} · Journal entries in selected range: {journalEvents.length}{journalEvents.length?` · Latest ${new Date(journalEvents[0].created_at).toLocaleTimeString()}`:""}</p>
          {experiment.decisions>0 && journalEvents.length===0 && <p className="world-warning" role="status">Decisions are recorded, but no journal events were returned for the selected time range. Check the journal API, event timestamps, and selected history window.</p>}
          {!!experiment.recentOutcomes?.length && <details><summary>Recent tool outcomes and errors ({experiment.recentOutcomes.length})</summary><ul>{experiment.recentOutcomes.slice(0,10).map((outcome,i)=><li key={i}>{new Date(outcome.at).toLocaleTimeString()} · {outcome.action??"event"}: {outcome.text}</li>)}</ul></details>}
          <button type="button" disabled={exporting} onClick={()=>void exportWorld("/api/world/experiment/export")}>Download experiment JSON</button>
        </> : <p className="meta">Loading experiment status…</p>}
        {experimentError && <p role="alert" className="world-warning">{experimentError}</p>}
      </section>}
      <section className="world-card world-journal">
        <div className="world-journal-head">
          <h2>Activity log</h2>
          <div className="world-journal-controls">
            <div className="world-journal-filter">
              <label htmlFor="world-journal-window">History</label>
              <select id="world-journal-window" value={journalWindow} onChange={event=>setJournalWindow(event.target.value as JournalWindow)}>
                <option value="all">Most recent</option><option value="1h">Last hour</option><option value="6h">Last 6 hours</option>
                <option value="24h">Last 24 hours</option>
              </select>
            </div>
            <div className="world-journal-buttons">
              {isOwner && <label className="world-journal-date" htmlFor="world-archive-date">
                <span>Archive date</span>
                <input id="world-archive-date" type="date" value={archiveDate}
                  max={new Date().toISOString().slice(0,10)}
                  onChange={event=>setArchiveDate(event.target.value)} />
              </label>}
              <button className="world-journal-refresh" type="button" title="Refresh activity log" aria-label="Refresh activity log" disabled={journalLoading} onClick={()=>{void refresh();void loadJournal(journalWindow);}}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg>
              </button>
              {isOwner && <select className="world-journal-export" aria-label="Export activity log" value="" disabled={exporting} onChange={event=>{
                const action=event.target.value;
                if(action==="log") void exportWorld();
                if(action==="day"&&archiveDate) void exportWorld("/api/world/archive/day?date="+encodeURIComponent(archiveDate));
              }}>
                <option value="" disabled>{exporting?"Exporting…":"Export"}</option>
                <option value="log">Export log</option>
                <option value="day" disabled={!archiveDate}>Download day</option>
              </select>}
            </div>
          </div>
        </div>
        <p className="meta">See Nimo’s actions, thoughts and status changes. Read the full entries in Journal. Private messages stay in Messages; the complete export requires owner access.</p>
        {exportError&&<p className="world-warning" role="alert">{exportError}</p>}
        {isOwner && exportLoginRequired&&<form className="world-journal-export-login" onSubmit={event=>void signInForExport(event)}>
          <label htmlFor="world-export-token">Owner access token</label>
          <input id="world-export-token" type="password" value={exportToken}
            autoComplete="off" onChange={event=>setExportToken(event.target.value)}
            placeholder="Enter your token once" required />
          <button disabled={!exportToken.trim()||exporting} type="submit">{exporting?"Signing in…":"Sign in and export"}</button>
        </form>}
        {journalError&&!data?.offline&&<p className="world-warning" role="alert">{journalError}</p>}
        {data?.offline&&<p className="meta">Showing activity saved with the offline snapshot. Date-range filtering and older pages require D1.</p>}
        {visibleLog.length ? groupedLog.map(event => (
          <article key={event.id} className="world-event">
            <div><time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time><span>{event.label}</span></div>
            {event.movement && (
              <p className="world-event-route"><strong>From:</strong> {event.movement.from} <span aria-hidden="true">→</span> <strong>To:</strong> {event.movement.to}</p>
            )}
            {event.narration && <p className="world-event-narration"><strong>Nimo:</strong> {event.narration}</p>}
            {event.outcome && <p className="world-event-result">{event.label!=="Journal"&&<><strong>{event.narration ? "Result:" : "Event:"}</strong>{" "}</>}{event.outcome}</p>}
          </article>
        )) : <p className="meta">{journalLoading?"Loading activity…":"No activity on this page."}</p>}
        {journalHasMore&&!data?.offline&&<button type="button" className="world-journal-more" disabled={journalLoading}
          onClick={()=>void loadJournal(journalWindow,true)}>{journalLoading?"Loading…":"Load earlier events"}</button>}
      </section>
      </aside>
  );
}
