type SnapshotSignals = {
  offline?: boolean;
  world?: {state?: {tickCount?: number}};
  position?: {x:number;y:number};
  journey?: {status:string;stepIndex:number;startedAt:string|null};
};

const MIN_REFRESH_INTERVAL_MS=60_000;
const RECONCILE_INTERVAL_MS=10*60_000;

/** Stable even if the live countdown, budget status, or timestamps change.
 * Map detail can change after a decision, a journey advances, or data recovers.
 */
export function snapshotRefreshKey(source:SnapshotSignals) {
  return JSON.stringify([
    source.offline===true,source.world?.state?.tickCount??null,
    source.position?.x??null,source.position?.y??null,
    source.journey?.status??null,source.journey?.stepIndex??null,source.journey?.startedAt??null,
  ]);
}

/** Keep inexpensive live polling separate from the large map snapshot. */
export function shouldRefreshFullSnapshot(now:number,lastAttempt:number,previousKey:string|null,liveKey:string|null) {
  const age=now-lastAttempt;
  // Reconcile infrequent out-of-band changes and recover from failed requests
  // without falling back to downloading the full map every minute while idle.
  if (age>=RECONCILE_INTERVAL_MS) return true;
  return age>=MIN_REFRESH_INTERVAL_MS && liveKey!==null && liveKey!==previousKey;
}
