# Production replay

Use this to ask what Nimo would choose from a real starting state. It runs the checked-out Worker on a private in-memory copy, with the deployment variables in wrangler.toml. It never injects a goal. A snapshot with an existing goal or queue retains it. Look at initialGoal and initialQueue before treating a run as free choice.

## Run

After merge, manually dispatch **Nimo production replay** on main during awake hours. The default cap of zero runs an offline integration check. A positive whole-pence cap explicitly starts paid Luna decisions. Start with control. Use a comparison only for a preselected hypothesis and an approved total allowance. Runs cannot automatically retry.

The workflow takes one read-only D1 export, uses export completion as the approximate capture instant and deletes its temporary copy. Only the redacted summary is uploaded, including fixed rejection codes and safe schema diagnostics for invalid choices. Exact raw prompts and responses are not retained by this harness. For exact reuse, keep a trusted private D1 SQL export outside Git and supply its original UTC capture instant locally. The importer executes SQL. Never load untrusted files.

From world-worker with Node 24 and installed dependencies, run an offline check with

```sh
node scripts/production-replay.mjs --snapshot /private/world.sql \
  --at 2026-12-15T14:22:16Z --decisions 50
```

Offline probes use scripted remember responses and zero usage. They test execution and timing only. For an approved model run supply OPENAI_API_KEY and add --paid-cap-pence with the approved whole number. Only the unmodified decision payload goes to the model, including private context just as in production. The Worker reserves each call against the copied ledger. An independent experiment cap checks the reservation before sending and replaces it with the Worker charge on settlement. Unsettled calls retain the full reservation and stop the run. Charges use repository estimates in micro-GBP. The cap covers both arms and any remaining fractional penny is rounded down before starting the second.

## Matched comparison

The first optional experiment changes only ACTION_OUTCOME_RECALL from meals to off. This disables targeted meal recall and can also affect the urgent fullness menu. It does not remove food memories from ordinary retrieval. Both arms import the same SQL and start at the same virtual instant. Preselect one --compare value.

- repeated-meals requires two meals at 80% or higher recorded fullness.
- project-loop requires two unchanged updates or edits without a status change.
- no-research-or-code requires at least one accepted action and zero Oracle questions or code saves.

These are screening thresholds, not judgements about motivation. A missing symptom skips the candidate. Inspect the sequence and compare multiple matched snapshots before attributing a change to recall. Do not pool incomplete or scripted runs with model results. A matched pair alone cannot establish generalisation.

## Interpretation

The clock jumps over cooldowns without sleeping. The workflow can resume a manually paused isolated copy and advance virtual time to the next scheduled wake; the summary reports both explicitly. This never changes the production control flag. JS and SQLite share simulated time for hunger, crops, queues, budget release and pilot cutoffs. Steps include automatic travel and queued actions separately from decisions. Repeated means adjacent identical accepted action names, regardless of target. An output counts a queued Oracle question, locally acknowledged code draft, finished sketch or document write. The cost per output measures these events, not quality or unique work.

This replays decisions from an initial state, not the whole production scheduler. It does not simulate future visitors, independent memory consolidation, Oracle answers, service latency or real cache expiry. Workshop writes are stubbed, and Oracle questions stay in the copy. Unsupported requests stop the run. Check the stop field for sleep, cap or other interruptions. Rapid model calls may overstate live caching. Compare request hashes only for identical code, inputs and timing. Historical prompts can differ if the production revision or environment changed.

## Matched garden-editing comparison

Select `world-editing` in the production replay workflow (or use `--compare world-editing` with a trusted private capture). It fails closed before model calls if the snapshot does not contain exactly 12 wildflower patches. Both arms import the same SQL at the same time, apply the trowel inventory migration to their copies if needed, and run the existing hourly planner and actor with identical settings apart from `WORLD_EDITING_ENABLED`. A paid run requires an explicitly approved **even** total whole-pence cap, divided equally with no transfer of funds between arms. Zero-cost probes are scripted and never establish voluntary behaviour. Use 34–50 decisions per arm to observe more than one hourly plan; keep the current model and output limits.

The redacted report includes purchased/owned trowel status, moves, clears, repeated edits of one patch, immediate reversals, changed areas revisited after leaving reach, distinct edits and the final committed patch count. It also reports whether the last change to each edited patch is still present in the copy. Routine meals, plot care and trading remain in the ordinary action counts. A revisit is evidence of physical return, not evidence of intention; judge meaningful purpose from the relevant private planner and action receipts, and do not claim success just because a purchase or a move occurred. No raw planner text, private prompts, patch targets or coordinates are exported. The harness retains its existing snapshot-only/isolated service limitations.

## Matched drawing feedback comparison

Use `--compare drawing-feedback` with a trusted snapshot containing one active
sketch; all four arms start from the same saved page, clock, actor, schemas and
allowance. Only `DRAWING_FEEDBACK` differs: baseline, guidance, spatial, visual.
The common inspection-budget bug fix is present in all arms. The visual arm
uses one inline low-detail 240×180 image after a confirmed drawing change or
review; review adds a transient grid. It does not buy a separate critique.
The isolated actor harness preserves a captured pursuit but does not schedule
new hourly plans. Unsupported side-service requests stop the run before
transport, including a separate finished-art inspection. A completed sketch
can be left behind by Nimo; the test never forces him to continue.

For a reproducible synthetic page with no private state, run:

    node scripts/drawing-replay.mjs --out /private/drawing-result --decisions 20 --paid-cap-pence 100

Omit the paid option to exercise scripted transport without paid calls. The
total cap must be divisible by four and no greater than 100p; each arm has an
independent identical cap (no transfer). The real model requires an
`OPENAI_API_KEY`. The local directory contains anonymised final PNGs for the initial and any subsequently created pages,
a separate blind key and redacted report. The fixture intention is a tree
beside a quiet pond at dusk, with a reflection. Judge composition,
readability, colour, originality and intention before opening the key;
unfinished and abandoned outcomes must remain distinct from finished work.
Scripted strokes and reviews do not establish voluntary behaviour. A single
matched page is only a screen, not a general quality result. Usage in
scripted mode is zero; text bytes exclude image base64 and are not tokens.
Provider input/output usage, settled spend, reviews, undo, paper changes and
drawing status are reported for paid arms, both across the run and per page. Model validation rejections and action failures are separate. An unsuccessful visual request is
not proof that Luna sees the canvas; leave visual mode disabled until verified.
