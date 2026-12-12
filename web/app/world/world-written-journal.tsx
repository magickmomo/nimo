"use client";

import {useCallback,useEffect,useRef,useState} from "react";

type Entry={id:number;created_at:string;content:string};
type Page={view:"writing";entries:Entry[];hasMore:boolean;nextCursor:number|null;until:string};
const formatDate=new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"});

async function loadPage(signal:AbortSignal,previous?:Page):Promise<Page> {
  const params=new URLSearchParams({view:"writing"});
  if(previous?.hasMore&&previous.nextCursor!==null){
    params.set("before",String(previous.nextCursor));
    params.set("until",previous.until);
  }
  const res=await fetch("/api/world/journal?"+params,{cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
  const data=await res.json() as Partial<Page>&{error?:string};
  if(!res.ok||data.view!=="writing"||!Array.isArray(data.entries))throw Error(data.error??"Could not load Nimo’s journal.");
  return data as Page;
}

export default function WorldWrittenJournal({onClose}:{onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const active=useRef<AbortController|null>(null);
  const [page,setPage]=useState<Page>();
  const [pending,setPending]=useState(true);
  const [error,setError]=useState("");
  const request=useCallback((previous?:Page)=>{
    active.current?.abort();
    const controller=new AbortController();
    active.current=controller;
    setPending(true);
    setError("");
    void loadPage(controller.signal,previous).then(result=>{
      if(controller.signal.aborted)return;
      setPage(previous ? {...result,entries:[...previous.entries,...result.entries]} : result);
    }).catch(()=>{
      if(!controller.signal.aborted)setError("Could not load Nimo’s journal. Try refreshing.");
    }).finally(()=>{
      if(!controller.signal.aborted)setPending(false);
    });
  },[]);
  useEffect(()=>{
    const modal=dialog.current;
    modal?.showModal();
    request();
    return()=>{active.current?.abort();modal?.close();};
  },[request]);
  return <dialog ref={dialog} aria-labelledby="nimo-written-journal-title"
    className="world-card world-messages-panel world-written-journal"
    onCancel={event=>{event.preventDefault();onClose();}}>
    <div className="world-journal-head">
      <h2 id="nimo-written-journal-title">Nimo’s journal</h2>
      <div className="world-message-header-actions">
        <button type="button" onClick={()=>request()} disabled={pending}>Refresh</button>
        <button type="button" onClick={onClose}>Close</button>
      </div>
    </div>
    <p className="meta">Entries Nimo chose to write.</p>
    <div className="world-message-thread" aria-busy={pending}>
      {error&&<p className="world-warning" role="alert">{error}</p>}
      {pending&&!page&&<p className="meta" role="status">Loading journal…</p>}
      {page&&!page.entries.length&&<p className="meta">No journal entries yet.</p>}
      {page?.entries.map(entry=><article key={entry.id} className="nimo-request-entry world-written-entry">
        <time className="meta" dateTime={entry.created_at}>{formatDate.format(new Date(entry.created_at))}</time>
        <p>{entry.content}</p>
      </article>)}
      {page?.hasMore&&<button type="button" className="world-journal-more" disabled={pending}
        onClick={()=>request(page)}>{pending?"Loading…":"Load earlier entries"}</button>}
    </div>
  </dialog>;
}
