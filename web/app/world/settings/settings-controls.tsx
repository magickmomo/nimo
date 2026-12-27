"use client";

import { useCallback, useEffect, useState } from "react";
import { signOutOwner } from "../../../lib/owner-signout";

import type {Snapshot} from "../world-snapshot";
import SettingsDiscoveryMarker from "./settings-discovery-marker";
import SettingsDiagnostics from "./settings-diagnostics";
import SettingsOwnerTools from "./settings-owner-tools";

export default function SettingsControls({passwordSession}: {passwordSession:boolean}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async (throwOnError=false) => {
    try {
      const res = await fetch("/api/world", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to read world state");
      if (typeof data.autonomousEnabled !== "boolean") throw new Error("Worker needs the sleep-toggle update");
      setSnapshot(data);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load state");
      if(throwOnError)throw err;
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function signOut() {
    setBusy(true); setError(""); setNotice("");
    try {
      await signOutOwner(passwordSession);
      window.location.replace("/");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not sign out");
      setBusy(false);
    }
  }

  async function setAwake(enabled: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/world/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) window.location.replace("/login");
        throw new Error(data.error || "Could not change setting");
      }
      if (typeof data.autonomousEnabled !== "boolean") throw new Error("Invalid Worker response");
      setSnapshot(s => s && ({ ...s, autonomousEnabled: data.autonomousEnabled,manualAutonomousEnabled:data.manualAutonomousEnabled,scheduledAsleep:data.scheduledAsleep }));
      setNotice(enabled ? (data.scheduledAsleep ? "Owner pause removed. Nimo will wake at 06:00 UK time." : "Nimo is awake. A paused journey resumes, or a new decision becomes eligible at the next scheduled check.") :
        "Nimo is sleeping. Decisions and active travel are paused.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update sleep setting");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="world-page">
      <p className="eyebrow">Nimo · administrator</p>
      <h1>Settings</h1>
      <p className="lead">Manage Nimo’s world, private workspace and account.</p>
      <div className="world-card">
        <h2>Account</h2>
        <p>Signed in as administrator.</p>
        <button type="button" disabled={busy} onClick={()=>void signOut()}>Sign out</button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="world-card"><h2>Character Studio</h2><p>Adjust Nimo’s appearance, preview poses, and save character versions.</p><a href="/world/settings/character">Open Character Studio</a></div>
      <div className="world-card">
        <h2>Autonomous loop</h2>
        {snapshot?.journey && snapshot.journey.status !== "idle" && <p className="meta">Journey: {snapshot.journey.status} · {snapshot.journey.stepIndex} of {Math.max(0,snapshot.journey.path.length-1)} steps completed.</p>}
        <p><strong>Current status: </strong>
          {snapshot ? snapshot.scheduledAsleep ? "Sleeping — nightly rest" : snapshot.autonomousEnabled ? "Awake — enabled" : "Sleeping — owner pause" : "Loading…"}
        </p>
        <p className="meta">
          Nimo rests daily from 22:00 to 06:00 Europe/London time, including daylight-saving changes. Your manual pause persists across mornings. Sleep pauses walking and skips new OpenAI calls.
          A request already in progress may still be billed.
        </p>
        <div className="voice-controls">
          <button type="button" disabled={busy || !snapshot?.manualAutonomousEnabled}
            onClick={() => void setAwake(false)}>Put Nimo to sleep</button>
          <button type="button" disabled={busy || !snapshot || snapshot.manualAutonomousEnabled!==false}
            onClick={() => void setAwake(true)}>Wake Nimo up</button>
          <button type="button" onClick={() => void refresh()} disabled={busy}>Refresh status</button>
        </div>
        {notice && <p role="status">{notice}</p>}
      </div>
      <SettingsOwnerTools snapshot={snapshot} onRefresh={()=>refresh(true)}/>
      <SettingsDiscoveryMarker/>
      <SettingsDiagnostics data={snapshot} onRateChanged={rate=>setSnapshot(s=>s&&({...s,hungerRate:rate}))}/>
      <div className="world-card">
        <h2>Social drafts</h2>
        <p>Review drafts Nimo writes. Nothing is sent to Bluesky.</p>
        <p><a href="/world/settings/social">Open social drafts</a></p>
      </div>
      <p><a href="/">Return to Nimo’s Garden</a></p>
    </div>
  );
}
