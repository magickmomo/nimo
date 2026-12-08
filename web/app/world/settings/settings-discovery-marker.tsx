"use client";

import {useEffect,useState} from "react";
import type {DiscoveryMarker,MarkerProposal} from "../../../../shared/world-model/discovery-marker";

type MarkerReview={enabled:boolean;proposal:MarkerProposal|null;marker:DiscoveryMarker|null};
const api="/api/world/discovery-marker";
export default function SettingsDiscoveryMarker(){
  const [open,setOpen]=useState(false);
  const [data,setData]=useState<MarkerReview|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    setError("");
    void fetch(api,{cache:"no-store",signal:controller.signal})
      .then(async r=>{if(!r.ok)throw Error("Could not load discovery marker");return await r.json() as MarkerReview;})
      .then(d=>{if(!controller.signal.aborted)setData(d);})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return()=>controller.abort();
  },[open]);
  async function review(proposal:MarkerProposal,choice:"approve"|"decline"){
    if(busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      const res=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:proposal.id,review:choice})});
      const body=await res.json();
      if(!res.ok)throw Error(body.error||"Could not review marker");
      setData(body);
      setNotice(choice==="approve"?"Marker placed. Nimo can now visit it.":"Proposal declined. No marker was placed.");
    }catch(e){setError(e instanceof Error?e.message:"Could not review marker");}
    finally{setBusy(false);}
  }
  return <details className="world-card world-secondary-panel" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Discovery marker</summary>
    {error&&<p className="error" role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {data?.proposal?<div>
      <p><strong>Proposed tile:</strong> ({data.proposal.x+1}, {data.proposal.y+1})</p>
      <blockquote>{data.proposal.note}</blockquote>
      <p className="meta">Approval places the only discovery marker and makes this note visible to visitors.</p>
      <div className="voice-controls">
        <button type="button" disabled={busy} onClick={()=>{if(data.proposal)void review(data.proposal,"approve");}}>Approve and place</button>
        <button type="button" disabled={busy} onClick={()=>{if(data.proposal)void review(data.proposal,"decline");}}>Decline</button>
      </div>
    </div>:data?.marker?<p>Placed at ({data.marker.x+1}, {data.marker.y+1}). <a href="/world">View garden</a></p>
      :data?.enabled===false?<p className="meta">Discovery markers aren’t enabled in this world.</p>
      :data?.enabled?<p className="meta">Nimo hasn’t proposed a marker yet.</p>
      :!error&&<p className="meta">Checking for a proposal…</p>}
  </details>;
}
