"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {shouldRefreshFullSnapshot,snapshotRefreshKey} from "../../lib/world-snapshot-refresh";
import {readGardenAccount} from "../../lib/garden-account";
import type {Snapshot} from "./world-snapshot";

export function useWorldSnapshot() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [accountReady,setAccountReady]=useState(false);
  const [initialLoading,setInitialLoading]=useState(true);
  const [error, setError] = useState("");
  const [clock, setClock] = useState(Date.now());
  const fullSnapshotKey=useRef<string|null>(null);
  const lastFullAttempt=useRef(0);
  const fullRequest=useRef<Promise<void>|null>(null);
  const refresh = useCallback(() => {
    if (fullRequest.current) return fullRequest.current;
    lastFullAttempt.current=Date.now();
    const request=(async()=>{
      try {
        const res = await fetch("/api/world", { cache: "no-store", signal:AbortSignal.timeout(22000) });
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
    // Map and account requests can settle in parallel. The server still gates private data.
    let active=true;
    const refreshOwnerSession=()=>{
      void readGardenAccount().then(({session})=>{
        if(active){setIsOwner(Boolean(session?.authenticated));setAccountReady(true);}
      });
    };
    refreshOwnerSession();
    void refresh();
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
    // Clock-only updates don't touch Cloudflare at all.
    const clockInterval = window.setInterval(() => setClock(Date.now()), 1000);
    return () => {
      active=false;
      document.removeEventListener("visibilitychange", refreshOnVisible);
      window.removeEventListener("focus", refreshOnFocus);
      window.clearInterval(liveInterval);
      window.clearInterval(clockInterval);
    };
  }, [refresh, refreshLive]);
  const retry=()=>{setInitialLoading(true);void refresh();};
  return {data,isOwner,accountReady,initialLoading,error,refresh,retry,clock};
}
