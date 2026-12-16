# Compare Luna with and without a side planner

The test isolates the effect of planning first, then which model does the
planning. Every lane uses Luna to execute, the same Worker rules (including
the travel and unavailable-action recovery fixes), the same bounded-goal
schema, the same fixed world prompt and an independent import of the same
snapshot. Only the side-planner hook differs. Normal action queue/pacing rules
remain intact. The order is reversed for the second snapshot.

Use one pinned world snapshot taken during a genuine repeat loop and one from
normal activity. Record read-only capture time, SQL SHA-256, world tick,
last-tick timestamp, and max event ID. Keep the SQL, prompt and manifest out
of Git. Choose the snapshot classification before seeing replay outcomes.
Each lane gets 16 actor decisions for the initial screen (the runner allows
15–20) with no more than four planner calls. Exact live state is the starting
point; subsequent actions are simulated, not predictions.

```sh
node scripts/three-way-planner-replay.mjs /private/world-prompt.txt /private/manifest.json
```

The default is offline with scripted responses. A single snapshot is allowed
for an offline smoke test only. Manifest shape:

```json
{"turns":16,"snapshots":[{"label":"loop","file":"loop.sql","sha256":"<64 hex digits>","capturedAt":"<ISO UTC timestamp>","tick":0,"lastTick":"<ISO UTC timestamp>","lastEvent":0},{"label":"normal","file":"normal.sql","sha256":"<64 hex digits>","capturedAt":"<ISO UTC timestamp>","tick":0,"lastTick":"<ISO UTC timestamp>","lastEvent":0}]}
```

Paid mode requires separate approval for the combined cap, a short-lived
runner secret, verified provider rates and both exact snapshots. The launcher
must use a private input channel (never commit raw inputs). Set
`REPLAY_APPROVED_CAP_PENCE`, the two disjoint reservation caps
`REPLAY_LUNA_CAP_PENCE` (actor) and `REPLAY_SOL_CAP_PENCE` (both planner
models together), the two standard Sol USD/million rate variables and
`OPENAI_API_KEY`, then pass `--paid`. No automatic GitHub workflow triggers
this runner. The existing one-off workflow is not reused. Reservations apply
before calls, no unattended retries, and missing settlement terminates the
comparison. Early stopped lanes are not evidence that a model chose to stop.
External Workshop persistence is stubbed; no real files get published. Oracle
answers are not simulated. Report those limits if a lane reaches either.

Use the redacted report to distinguish verified actor goal completion, plan
completion, and stalls. Both completions on one step count as one episode.
A follow-through requires a different verified activity within five actor
decisions, not merely another goal label, project-note edit or walk. Report
episodes with too little remaining window separately, along with failed
actions, rejection/streak counts, critical-fullness steps and measured spend
per completed goal episode. Inspect the underlying event sequences for
repeated tiny goals or activity swaps that still aren't useful. Two snapshots
give directional evidence, not sufficient grounds for an unattended rollout.
