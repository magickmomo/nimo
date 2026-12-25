"use client";

import {useEffect,useState} from "react";
import ActionQueuePanel from "../action-queue-panel";
import {gardenObjectName} from "../garden-object-names";
import {getBudgetPause,type Snapshot} from "../world-snapshot";

export default function SettingsDiagnostics({data,onRateChanged}:{
  data:Snapshot|null;onRateChanged:(rate:number)=>void;
}){
  const [open,setOpen]=useState(false);
  const [settingRate,setSettingRate]=useState(false);
  const [error,setError]=useState("");
  const [budget,setBudget]=useState<{enabled:boolean;dailyMicropounds:number;monthlyMicropounds:number;dailyLimit:number;monthlyLimit:number;pacedLimit:number;stopped:string|null;memory?:{enabled:boolean;dailyMicropounds:number;monthlyMicropounds:number;dailyLimit:number;monthlyLimit:number}}|null>(null);
  const {pause,pauseLabel}=getBudgetPause(data?.world.state);
  async function changeRate(rate:number){
    if(settingRate)return;
    setSettingRate(true);setError("");
    try{
      const response=await fetch("/api/world/hunger-rate",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({rate})
      });
      const body=await response.json();
      if(!response.ok||typeof body.hungerRate!=="number")throw Error(body.error||"Unable to update fullness rate");
      onRateChanged(body.hungerRate);
    }catch(e){setError(e instanceof Error?e.message:"Unable to update fullness rate");}
    finally{setSettingRate(false);}
  }
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    const load=async()=>{
      if(document.visibilityState!=="visible")return;
      try{
        const r=await fetch("/api/world/budget",{cache:"no-store",signal:controller.signal});
        if(!r.ok)throw Error();
        const b=await r.json();
        if(!controller.signal.aborted)setBudget(b);
      }catch{if(!controller.signal.aborted)setBudget(null);}
    };
    void load();
    const timer=window.setInterval(()=>void load(),60_000);
    return()=>{controller.abort();window.clearInterval(timer);};
  },[open]);
  return <details className="world-card world-secondary-panel world-operator-settings" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Diagnostics &amp; controls</summary>
    {error&&<p role="alert" className="error">{error}</p>}
        <p className="meta">Technical history remains in the owner export.</p>
        <div className="world-hunger-rate">
          <label htmlFor="hunger-rate">Fullness decrease (percentage points per second)</label>
          <select id="hunger-rate" value={String(data?.hungerRate??1/60)}
            disabled={settingRate||!data||data.offline} onChange={e=>void changeRate(Number(e.target.value))}>
            <option value={String(1/60)}>1% per minute</option>
            {Array.from({length:26},(_,i)=>i/10).map(rate=><option key={rate} value={String(rate)}>{rate.toFixed(1)}% per second</option>)}
          </select>
        </div>

        <ActionQueuePanel active={open} names={Object.fromEntries((data?.objects??[]).map(o=>[o.id,gardenObjectName(o)]))}/>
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
        <p className="meta">Last loaded turn: {data?.world.state?.tickCount ?? "—"}{data?.offline ? " · offline snapshot" : ""}</p>

  </details>;
}
