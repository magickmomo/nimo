# E03A — Affect dynamics (offline)
Hypothesis: persistent PAD coordinates can accumulate distinct responses to appraisals and recover during idle time.
Scope: pure state transition with JSON round-trip tests. No runtime wiring, D1 migration, policy change, model calls or deployment.
Initial coefficients are experimental, not validated emotion measurements. Half-life: 30 minutes of elapsed world time. Events are applied once per call; caller must deduplicate when integrating persistence. Idle updates do not increment the event counter.
Run from repo root: node --experimental-strip-types --test world-worker/tests/affect-engine.test.mjs (Node 22.6+); also npm test --prefix world-worker and npm run typecheck --prefix world-worker.
Next: replay identical recorded appraisal sequences with and without affect, inspect trajectories; only then integrate durable storage and real appraisal signals. No subjective experience is implied.
