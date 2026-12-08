"use client";

import {useEffect, useState} from "react";
import {usePathname} from "next/navigation";
import GardenRendererToggle from "./world/garden-renderer-toggle";
import {readGardenAccount,type GardenSession} from "../lib/garden-account";
import {signOutOwner} from "../lib/owner-signout";

export const refreshRequestsBadgeEvent="nimo:refresh-requests-badge";

export default function AdminSettingsLink() {
  const pathname = usePathname();
  const [session, setSession] = useState<GardenSession | null>(null);
  const [pendingRequests,setPendingRequests]=useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let request: AbortController | undefined;
    function check() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      if(pathname==="/world"){
        void readGardenAccount().then(({session,pending})=>{
          if(controller.signal.aborted)return;
          setSession(session);
          setPendingRequests(pending);
        });
        return;
      }
      void fetch("/api/world/session", {cache:"no-store", signal:controller.signal})
        .then(async response => response.ok ? await response.json() as GardenSession : null)
        .then(result => { if (!controller.signal.aborted) setSession(result); })
        .catch(() => { if (!controller.signal.aborted) setSession(null); });
    }
    check();
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    return () => {
      request?.abort();
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
    };
  }, [pathname]);

  useEffect(()=>{
    if(!session?.authenticated||!(pathname==="/world"||pathname.startsWith("/world/settings")))return;
    let request:AbortController|undefined;
    const load=()=>{
      if(document.visibilityState!=="visible")return;
      request?.abort();
      const controller=new AbortController();
      request=controller;
      void fetch("/api/world/requests",{cache:"no-store",signal:controller.signal})
        .then(async response=>response.ok?await response.json() as {pending?:number}:null)
        .then(result=>{if(!controller.signal.aborted)setPendingRequests(Math.max(0,Number(result?.pending)||0));})
        .catch(()=>{});
    };
    if(pathname!=="/world")load();
    const timer=window.setInterval(load,30_000);
    document.addEventListener("visibilitychange",load);
    window.addEventListener(refreshRequestsBadgeEvent,load);
    return()=>{
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange",load);
      window.removeEventListener(refreshRequestsBadgeEvent,load);
    };
  },[session?.authenticated,pathname]);

  async function signOut() {
    if (busy || !session?.authenticated) return;
    setBusy(true);
    setError("");
    try {
      await signOutOwner(session.passwordSession);
      window.location.replace("/world");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not sign out");
      setBusy(false);
    }
  }

  if (!session?.authenticated && pathname === "/login") return null;
  return <nav className="site-account-nav" aria-label={pathname==="/world"?"Garden and account controls":"Account navigation"}>
    {pathname==="/world"&&<GardenRendererToggle/>}
    {session?.authenticated ? <>
      <a className="site-owner-link" href="/world/settings" aria-current={pathname === "/world/settings" ? "page" : undefined}>Settings{pendingRequests>0&&(pathname==="/world"||pathname.startsWith("/world/settings"))&&
        <span className="nimo-unread-count" aria-label={pendingRequests+" pending requests"}>{pendingRequests>99?"99+":pendingRequests}</span>}</a>
      <button className="site-owner-link" type="button" disabled={busy} onClick={()=>void signOut()}>{busy ? "Signing out…" : "Sign out"}</button>
    </> : <a className="site-owner-link" href="/login">Sign in</a>}
    {error && <span className="site-account-error" role="alert">{error}</span>}
  </nav>;
}
