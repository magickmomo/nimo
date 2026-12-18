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
