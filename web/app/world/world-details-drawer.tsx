"use client";

import {useEffect,useState} from "react";
import ActionQueuePanel from "./action-queue-panel";
import {getBudgetPause,type Snapshot} from "./world-snapshot";

export default function WorldDetailsDrawer({data,isOwner,open,selectedObjectId,onClose,clock,settingRate,changeRate}:{
  data:Snapshot; isOwner:boolean; open:boolean; selectedObjectId:string|null; onClose:()=>void;
  clock:number; settingRate:boolean; changeRate:(rate:number)=>Promise<void>;
}) {
  const [diagnosticsOpen,setDiagnosticsOpen]=useState(false);
  const [budget,setBudget]=useState<{enabled:boolean;dailyMicropounds:number;monthlyMicropounds:number;dailyLimit:number;monthlyLimit:number;pacedLimit:number;stopped:string|null;memory?:{enabled:boolean;dailyMicropounds:number;monthlyMicropounds:number;dailyLimit:number;monthlyLimit:number}}|null>(null);
  useEffect(()=>{if(!isOwner||!open)return;let active=true;const load=async()=>{try{const r=await fetch("/api/world/budget",{cache:"no-store"});if(!r.ok)throw Error();const b=await r.json();if(active)setBudget(b);}catch{if(active)setBudget(null);}};void load();const timer=window.setInterval(()=>{void load();},60000);return()=>{active=false;window.clearInterval(timer);};},[isOwner,open]);
  useEffect(()=>{if(!open)setDiagnosticsOpen(false);},[open]);
  if(!open)return null;
  const state=data.world.state;
  const {pause,pauseLabel}=getBudgetPause(state);
  const selectedObject = data?.objects?.find(o=>o.id===selectedObjectId);
  const selectedFood = data?.food?.trees.find(t=>t.id===selectedObjectId);
  const seconds = data && !data.offline ? Math.max(0, Math.ceil((Date.parse(data.world.next_tick) - clock) / 1000)) : 0;
  return (
      <aside className="world-detail-drawer" aria-label="World details">
        <div className="world-detail-drawer-heading"><strong>World details</strong><button type="button" onClick={onClose}>Close</button></div>
      <details className="world-card world-object-memory world-secondary-panel" open={Boolean(selectedObjectId)} key={selectedObjectId ?? "no-selection"}>
        <summary>Object details {selectedObject ? `· ${selectedObject.label || selectedObject.id}` : "· select an object on the map"}</summary>
        {selectedObject ? <>
          <h3>{selectedObject.label || selectedObject.kind} <small>({selectedObject.x+1}, {selectedObject.y+1})</small></h3>
          <p className="meta">Environment ID: <code>{selectedObject.id}</code> · {selectedObject.inspectionCount} recorded observations</p>
          {selectedObject.id === data?.vending?.machineId && data.vending.inspected && <div className="world-vending-items">
            <p><strong>Machine balance:</strong> {data.vending.coins} coins</p>
            <ul>{data.vending.items.map(item=><li key={item.id}>{item.label} · {item.price} coins · {item.available?"Available":"Coming soon"} · {item.description}</li>)}</ul>
          </div>}
          {selectedFood&&<p><strong>Last observed fruit:</strong> {selectedFood.seen_fruit??"Not inspected since fruit was introduced"}
            {selectedFood.seen_fruit&&` · ${selectedFood.last_seen_stock??"?"} fruit last seen`}
            {selectedFood.last_inspected_at&&<small> (observed {new Date(selectedFood.last_inspected_at).toLocaleString()}; stock may have changed)</small>}
          </p>}
          <p><strong>Nimo's label:</strong> {selectedObject.label || "Not named yet"}</p>
          <p><strong>Nimo's note:</strong> {selectedObject.note || "No personal note yet"}</p>
          <p><strong>Last comparison:</strong> {selectedObject.latestComparison || "No post-migration inspection yet"}</p>
          {selectedObject.observations.length ? <ol className="world-observation-list">
            {selectedObject.observations.slice(0,15).map(observation=>(
              <li key={observation.id}>
                <time dateTime={observation.at}>{new Date(observation.at).toLocaleString()}</time>
                <strong>{observation.comparison}</strong>
                {observation.changedProperties.length>0 && <span>Changed: {observation.changedProperties.join(", ")}</span>}
                <p>{observation.properties.appearance}</p>
              </li>
            ))}
          </ol> : <p className="meta">Nimo has not recorded a structured inspection of this object yet.</p>}
          <p className="meta">Environment properties are verified; labels and notes are Nimo's own interpretation.</p>
        </> : <p className="meta">Click an object in Nimo’s Garden to see his saved observations, labels and notes.</p>}
      </details>
      {isOwner && <details className="world-card world-secondary-panel world-operator-settings" onToggle={event=>setDiagnosticsOpen(event.currentTarget.open)}>
        <summary>Diagnostics &amp; controls</summary>
        <p className="meta">Technical history remains in the owner export.</p>
        <div className="world-hunger-rate">
          <label htmlFor="hunger-rate">Fullness decrease (percentage points per second)</label>
          <select id="hunger-rate" value={String(data?.hungerRate??1/60)}
            disabled={settingRate||!data||data.offline} onChange={e=>void changeRate(Number(e.target.value))}>
            <option value={String(1/60)}>1% per minute</option>
            {Array.from({length:26},(_,i)=>i/10).map(rate=><option key={rate} value={String(rate)}>{rate.toFixed(1)}% per second</option>)}
          </select>
        </div>

        <ActionQueuePanel active={diagnosticsOpen} names={Object.fromEntries((data.objects??[]).map(o=>[o.id,o.label||o.id]))}/>
        <h3>Action allowance</h3>
        {budget?.enabled ? <div className="world-budget-summary">
          <p>Daily: £{(budget.dailyMicropounds/1e6).toFixed(3)} / £{(budget.dailyLimit/1e6).toFixed(2)} · £{(Math.max(0,budget.dailyLimit-budget.dailyMicropounds)/1e6).toFixed(3)} remaining</p>
          <p>Monthly: £{(budget.monthlyMicropounds/1e6).toFixed(3)} / £{(budget.monthlyLimit/1e6).toFixed(2)}</p>
          <p>Released today: £{((budget.pacedLimit??budget.dailyLimit)/1e6).toFixed(3)}</p>
          {budget.stopped&&<p role="alert">Safety stop: {budget.stopped}</p>}
        </div>:<p className="meta">{budget?"Budget gate disabled":"Budget unavailable"}</p>}
        {budget?.memory && <>
          <h3>Memory review allowance</h3>
          {budget.memory.enabled ? <div className="world-budget-summary">
            <p>Daily: £{(budget.memory.dailyMicropounds/1e6).toFixed(3)} / £{(budget.memory.dailyLimit/1e6).toFixed(2)}</p>
            <p>Monthly: £{(budget.memory.monthlyMicropounds/1e6).toFixed(3)} / £{(budget.memory.monthlyLimit/1e6).toFixed(2)}</p>
          </div> : <p className="meta">No separate memory allowance configured.</p>}
        </>}
        {pause&&<p className="meta">{pauseLabel} · Next budget check {new Date(pause.retryAt).toLocaleString()} · Hunger paused</p>}
        <p className="meta">Available tools: {data?.availableTools?.join(", ") || "Checking…"}</p>
        <p className="meta">Decision #{state?.tickCount ?? "—"} · {data?.offline ? "Next decision unavailable while offline" : `Next decision in ${seconds}s`}</p>
      </details>}
      </aside>
  );
}
