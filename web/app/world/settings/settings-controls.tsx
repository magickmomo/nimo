"use client";

import { useCallback, useEffect, useState } from "react";

type WorldSnapshot = {
  autonomousEnabled: boolean;
  manualAutonomousEnabled?:boolean;
  scheduledAsleep?:boolean;
  journey?: { status: "idle" | "travelling" | "paused"; stepIndex: number; path: {x:number;y:number}[] };
  world: { state: { tickCount: number; lastTick: string | null } };
};

export default function SettingsControls({passwordSession}: {passwordSession:boolean}) {
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/world", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to read world state");
      if (typeof data.autonomousEnabled !== "boolean") throw new Error("Worker needs the sleep-toggle update");
      setSnapshot(data);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load state");
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function signOut() {
    setBusy(true); setError(""); setNotice("");
    try {
      if (passwordSession) {
        const response = await fetch("/api/auth/sign-out", {
          method:"POST", headers:{"Content-Type":"application/json"}, body:"{}",
        });
        if (!response.ok) throw new Error("Could not sign out of your account");
      }
      const response = await fetch("/api/world/session", {method:"DELETE"});
      if (!response.ok) throw new Error("Could not clear the owner session");
      window.location.replace("/world");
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
      <p className="lead">Pause both autonomous decisions and ongoing journeys. Nimo keeps his position, identity, memories, beliefs and journal.</p>
      <div className="world-card">
        <h2>Account</h2>
        <p>Signed in as administrator.</p>
        <button type="button" disabled={busy} onClick={()=>void signOut()}>Sign out</button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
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
      <p><a href="/world">Return to Nimo's world</a></p>
    </div>
  );
}
