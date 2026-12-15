# Independent goal review in production replay

This is an isolated experiment on top of the production replay runner. No deployed Worker, D1 schema or live feature flags change. The simulated clock skips waits without switching off hunger or changing the stored budget ledger.

## Study design

Use four copies of one trusted export with no active goal or queued actions, the same UTC timestamp, model, horizon and per-arm spending cap. Do not modify the starting goal or needs to obtain a more convenient state.

| Arm | Who chooses the goal | Who assesses it |
| --- | --- | --- |
| control | Production behaviour | Production behaviour |
| embedded | Luna supplies a finite goal alongside the first action | Luna assesses it in later decisions |
| auditor | Same embedded goal | A separate, restricted Luna request |
| feedback | Same embedded goal | Same reviewer with stalled, blocked, uncertain or waiting observations returned to Nimo |

The intervention removes update_intention and the parallel reflection commitment field. With no goal and no urgent need or pending visitor commitment, Nimo must give an objective and observable completion criterion on the same response as a normal action. During pursuit the goal is retained automatically. There is no standalone goal-setting turn. The independent reviewer can only return a classification, missing fact and receipt IDs. It cannot execute an action. No abandonment or revision is forced by the experiment. This also means an infeasible goal may stay open.

A receipt comes from the new step's own persisted tool event. Only supported successful actions qualify. Failure, an unexecuted plan, a repeated identical receipt and a missing event cannot establish completion. A queue submission proves submission only. Retrieval and draft receipts omit source contents. The auditor sees the original goal and up to six recent distinct receipts. Only distinct, current-window IDs can close a goal. The model evaluates semantic relevance, which can still be wrong. No receipts are written to the production memory store.

The feedback arm reports a stall after three consecutive steps without a new receipt. A repeated result may represent legitimate work. Audit statuses and repeated steps should be reviewed alongside the private trace. Native self-assessments can use the existing production evidence rules, so comparing embedded to auditor measures the combined reviewer and receipt change.

## Running

Use Node 24 with Worker dependencies installed. Keep trusted snapshots, keys and private traces outside Git. Generate an RSA key pair locally and give only the public key to the runner. The following commands run an offline transport check from world-worker.

```sh
umask 077
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out /private/replay.pem
openssl pkey -in /private/replay.pem -pubout -out /private/replay.pub
node scripts/run-auditor.mjs --snapshot /private/world.sql --at 2026-12-15T15:00:00Z \
  --arm auditor --decisions 50 --public-key /private/replay.pub --trace /private/auditor.sealed
node scripts/snapshot-envelope.mjs unseal /private/replay.pem /private/auditor.sealed /private/auditor.json
```

Supply the real capture time. Treatment arms stop when the production goal review pilot is unavailable. Scripted probes test wiring only. For an explicitly approved model run, supply OPENAI_API_KEY and --paid-cap-pence per process, with the sum of arm caps within the total authorisation. Each arm reserves both decision and reviewer costs using the repository pricing model. Review calls are charged against the experiment cap separately from the copied world's decision ledger. Do not retry a paid process without accounting for prior spend. Rapid calls may inflate cache savings.

Inspect stop, rejected, goals, verifiedCycles, cycles, counts, repeated, verdicts, auditCalls, auditCost and microGBP. A verified cycle is an in-run formation and closure with a citation originating in the same goal. The first action may finish a goal immediately. Count queued steps separately from decisions. Review whether goals differ and whether the receipts truly meet their criteria. Oracle answers, new visitors and background consolidation are not simulated. A saved code draft is a local acknowledgement only.

## Serial batch mode

With --arm all, the runner imports the original snapshot for each arm in order and shares a single --paid-cap-pence across all four. The trace path becomes a prefix for four sealed files. Usage without a confirmed settlement retains the full reservation. HTTP 429 responses use bounded backoff. Inspect errors and stop before comparing runs. A service failure can reduce the effective decision count even if the requested number of attempts was reached.

[Initial trial](https://github.com/magickmomo/nimo/actions/runs/49575546252) stopped early in three arms. Control ran 50 decisions. Embedded, auditor and feedback attempted 1, 3 and 4 respectively. The latter two closed one goal each after picking fruit. This is a partial integration result only. No ranking is justified.
