"use client";

import {useEffect,useState} from "react";
import {getBudgetPause,type Snapshot} from "./world-snapshot";

export default function WorldDetailsDrawer({data,isOwner,open,onClose,clock,settingRate,changeRate}:{
  data:Snapshot; isOwner:boolean; open:boolean; onClose:()=>void;
  clock:number; settingRate:boolean; changeRate:(rate:number)=>Promise<void>;
}) {
  const [budget,setBudget]=useState<{enabled:boolean;dailyMicropounds:number;monthlyMicropounds:number;dailyLimit:number;monthlyLimit:number;pacedLimit:number;stopped:string|null;memory?:{enabled:boolean;dailyMicropounds:number;monthlyMicropounds:number;dailyLimit:number;monthlyLimit:number}}|null>(null);
  useEffect(()=>{if(!isOwner||!open)return;let active=true;const load=async()=>{try{const r=await fetch("/api/world/budget",{cache:"no-store"});if(!r.ok)throw Error();const b=await r.json();if(active)setBudget(b);}catch{if(active)setBudget(null);}};void load();const timer=window.setInterval(()=>{void load();},60000);return()=>{active=false;window.clearInterval(timer);};},[isOwner,open]);
  if(!open||!isOwner)return null;
  const state=data.world.state;
  const {pause,pauseLabel}=getBudgetPause(state);
  const seconds = data && !data.offline ? Math.max(0, Math.ceil((Date.parse(data.world.next_tick) - clock) / 1000)) : 0;
  return (
      <aside className="world-detail-drawer" aria-label="World diagnostics">
        <div className="world-detail-drawer-heading"><strong>World diagnostics</strong><button type="button" onClick={onClose}>Close</button></div>
      {isOwner && <details className="world-card world-secondary-panel world-operator-settings">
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
