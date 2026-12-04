"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import "./login.css";

async function call(path: string, method = "GET", payload?: object) {
  const response = await fetch(path, {
    method, cache:"no-store",
    ...(payload ? {headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)} : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || result.error || "The account request failed");
  return result as {authenticated?:boolean; canSetUp?:boolean};
}

export default function Login() {
  const [signedIn, setSignedIn] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [canSetUp, setCanSetUp] = useState(false);
  const [ready, setReady] = useState(true);
  const [showLegacy, setShowLegacy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    void Promise.all([
      call("/api/auth/get-session").then(s=>setSignedIn(Boolean(s.authenticated))).catch(()=>setReady(false)),
      call("/api/auth/setup-status").then(s=>setCanSetUp(Boolean(s.canSetUp))).catch(()=>{}),
      call("/api/world/session").then(s=>{if(s.authenticated)setLegacy(true);}).catch(()=>{}),
    ]).finally(()=>setBusy(false));
  }, []);

  async function submit(event: FormEvent, kind: "password"|"setup"|"legacy"|"signout") {
    event.preventDefault();
    setError(""); setNotice(""); setBusy(true);
    try {
      if (kind === "legacy") {
        await call("/api/world/session", "POST", {token});
        setLegacy(true); setToken(""); setShowLegacy(false);
        window.location.assign("/world");
      } else if (kind === "signout") {
        if (signedIn) await call("/api/auth/sign-out", "POST", {});
        if (legacy) await call("/api/world/session", "DELETE");
        setSignedIn(false); setLegacy(false); setCanSetUp(false);
      } else {
        if (kind === "setup") {
          await call("/api/auth/setup", "POST", {code:code.trim(), email, password});
          setCode("");
          setCanSetUp(false);
          setNotice("Administrator created. Use these credentials to sign in.");
        } else {
          const session = await call("/api/auth/sign-in/email", "POST", {email,password});
          if (!session.authenticated) throw new Error("This account does not have owner access");
          // Make this a standalone password session; do not mask a failing password rollout with the legacy cookie.
          if (legacy) await call("/api/world/session", "DELETE");
          window.location.assign("/world");
        }
        setPassword("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The account request failed");
    } finally {setBusy(false);}
  }

  return <div className="nimo-login"><section>
    <a href="/world">← Nimo’s world</a>
    <h1>{signedIn ? "Owner account" : canSetUp ? "Set up your owner account" : "Owner sign-in"}</h1>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!ready && <p>Password sign-in is currently unavailable. You can still use your owner token.</p>}
    {signedIn ? <form onSubmit={event=>submit(event,"signout")}><button disabled={busy}>Sign out</button></form> : <>
      {ready && <form onSubmit={event=>submit(event,canSetUp ? "setup" : "password")}>
        {canSetUp && <>
          <p>Enter your one-time setup code and choose an email and password. Public registration is off.</p>
          <label>Setup code<input name="code" type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} onChange={event=>setCode(event.target.value)} required maxLength={128}/></label>
        </>}
        <label>Email<input name="email" type="email" autoComplete="username" value={email} onChange={event=>setEmail(event.target.value)} required maxLength={254}/></label>
        <label>Password<input name="password" type="password" autoComplete={canSetUp?"new-password":"current-password"} value={password} onChange={event=>setPassword(event.target.value)} required minLength={canSetUp?12:undefined} maxLength={128}/></label>
        <button disabled={busy}>{canSetUp?"Create administrator":"Sign in"}</button>
      </form>}
      {legacy && !canSetUp && <form onSubmit={event=>submit(event,"signout")}><button disabled={busy}>Clear owner token session</button></form>}
      {!legacy && <details open={showLegacy || !ready} onToggle={event=>setShowLegacy(event.currentTarget.open)}>
        <summary>Use the existing owner token</summary>
        <form onSubmit={event=>submit(event,"legacy")}>
          <label>Owner token<input name="token" type="password" autoComplete="off" value={token} onChange={event=>setToken(event.target.value)} required/></label>
          <button disabled={busy}>Unlock owner access</button>
        </form>
      </details>}
    </>}
  </section></div>;
}
