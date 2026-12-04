"use client";

import {useEffect, useState} from "react";
import {usePathname} from "next/navigation";
import {signOutOwner} from "../lib/owner-signout";

type OwnerSession = {authenticated:boolean; passwordSession:boolean};

export default function AdminSettingsLink() {
  const pathname = usePathname();
  const [session, setSession] = useState<OwnerSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let request: AbortController | undefined;
    function check() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      void fetch("/api/world/session", {cache:"no-store", signal:controller.signal})
        .then(async response => response.ok ? await response.json() as OwnerSession : null)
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
  }, []);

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
  return <nav className="site-account-nav" aria-label="Account navigation">
    {session?.authenticated ? <>
      <a className="site-owner-link" href="/world/settings" aria-current={pathname === "/world/settings" ? "page" : undefined}>Settings</a>
      <button className="site-owner-link" type="button" disabled={busy} onClick={()=>void signOut()}>{busy ? "Signing out…" : "Sign out"}</button>
    </> : <a className="site-owner-link" href="/login">Sign in</a>}
    {error && <span className="site-account-error" role="alert">{error}</span>}
  </nav>;
}
