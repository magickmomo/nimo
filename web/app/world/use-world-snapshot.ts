"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {shouldRefreshFullSnapshot,snapshotRefreshKey} from "../../lib/world-snapshot-refresh";
import type {Snapshot} from "./world-snapshot";

export function useWorldSnapshot() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [initialLoading,setInitialLoading]=useState(true);
  const [pendingRequests,setPendingRequests]=useState(0);
  const refreshRequestCount=useCallback(async()=>{
    try{const response=await fetch("/api/world/requests",{cache:"no-store"});
      if(!response.ok)return;
      const data=await response.json() as {pending?:number};
      setPendingRequests(Math.max(0,Number(data.pending)||0));
    }catch{/* Notification is best effort; inbox displays fetch errors. */}
  },[]);
  const [error, setError] = useState("");
  const [settingRate,setSettingRate]=useState(false);
  const [clock, setClock] = useState(Date.now());
  const fullSnapshotKey=useRef<string|null>(null);
  const lastFullAttempt=useRef(0);
  const fullRequest=useRef<Promise<void>|null>(null);
  const refresh = useCallback(() => {
    if (fullRequest.current) return fullRequest.current;
    lastFullAttempt.current=Date.now();
    const request=(async()=>{
      try {
        const res = await fetch("/api/world", { cache: "no-store" });
        const body = await res.json() as Snapshot & {error?:string};
        if (!res.ok) throw new Error(body.error || "Cannot load world");
        fullSnapshotKey.current=snapshotRefreshKey(body);
        setData(body);
        setError("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to connect");
      } finally {
        fullRequest.current=null;
        setInitialLoading(false);
      }
    })();
    fullRequest.current=request;
    return request;
  }, []);

  // Visible tabs keep lightweight polling for clocks, motion and recent
  // events. The costly full map refresh is driven by persisted changes.
  const refreshLive = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    let liveKey:string|null=null;
    try {
      const res = await fetch("/api/world/live", { cache: "no-store" });
      const body = await res.json() as Snapshot & {error?:string};
      if (!res.ok) throw new Error(body.error || "Cannot refresh live world");
      liveKey=snapshotRefreshKey(body);
      setData(previous => previous ? { ...previous, ...body } : previous);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to connect");
    }
    if (document.visibilityState==="visible" &&
      shouldRefreshFullSnapshot(Date.now(),lastFullAttempt.current,fullSnapshotKey.current,liveKey)) void refresh();
  }, [refresh]);

  useEffect(() => {
    // Owner-only controls are merely hidden here; mutation and data APIs
    // independently enforce authentication on the server.
    void fetch("/api/world/session", { cache: "no-store" })
      .then(async response => {
        const body = await response.json() as { authenticated?: boolean };
        setIsOwner(Boolean(body.authenticated));
        if(body.authenticated)void refreshRequestCount();
      }).catch(() => setIsOwner(false))
      .finally(() => { void refresh(); });
    const refreshOwnerSession = () => {
      void fetch("/api/world/session", { cache: "no-store" })
        .then(async response => {
          const body = await response.json() as { authenticated?: boolean };
          setIsOwner(Boolean(body.authenticated));
          if (body.authenticated) void refreshRequestCount();
        }).catch(() => setIsOwner(false));
    };
    const refreshOnVisible = () => {
      if (document.visibilityState === "visible") {
        refreshOwnerSession();
        void refreshLive();
      }
    };
    const refreshOnFocus = () => refreshOwnerSession();
    document.addEventListener("visibilitychange", refreshOnVisible);
    window.addEventListener("focus", refreshOnFocus);
    const liveInterval = window.setInterval(() => { void refreshLive(); }, 10000);
    const requestInterval=window.setInterval(()=>{
      if(document.visibilityState==="visible")void refreshRequestCount();
    },30000);
    // Clock-only updates don't touch Cloudflare at all.
    const clockInterval = window.setInterval(() => setClock(Date.now()), 1000);
    return () => {
      document.removeEventListener("visibilitychange", refreshOnVisible);
      window.removeEventListener("focus", refreshOnFocus);
      window.clearInterval(liveInterval);
      window.clearInterval(requestInterval);
      window.clearInterval(clockInterval);
    };
  }, [refresh, refreshLive, refreshRequestCount]);
  async function changeRate(value:number) {
    if(settingRate)return;
    setSettingRate(true);
    try{
      const response=await fetch("/api/world/hunger-rate",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({rate:value}),
      });
      const body=await response.json() as {hungerRate?:number;error?:string};
      if(!response.ok)throw Error(body.error||"Could not update hunger rate");
      setData(old=>old?{...old,hungerRate:body.hungerRate}:old);
      setError("");
    }catch(err){setError(err instanceof Error?err.message:"Unable to update hunger rate");}
    finally{setSettingRate(false);}
  }

  const retry=()=>{setInitialLoading(true);void refresh();};
  return {data,isOwner,initialLoading,pendingRequests,refreshRequestCount,
    error,refresh,retry,clock,settingRate,changeRate};
}
