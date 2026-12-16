# Sol plan / Luna action trial
This is a **replay-only** adapter, stacked on #289. No production flag, API ledger migration, or scheduler is added. The planner runs after a committed replay action on the existing sparse triggers. It returns one structured plan, not an action. Luna decides whether to adopt it; the engine verifies any completion.

Both comparison arms use the same bounded-goal code and full V2 world prompt. A verified draft save at the single Terminal now satisfies the Terminal receipt regardless of the adjacent standing tile. Pair one reconstructed rest case and one synthetic Terminal case, 12 Luna attempts per arm. This is a directional screen.

## Offline
From the repository root, supply the pinned V2 prompt as a private local file (never commit or print it):
```sh
node world-worker/scripts/sol-planner-screen.mjs /secure/path/world-prompt.txt
```
This stubs both provider responses and the private draft store. It checks the Worker path and request wiring, not autonomous model behaviour.

## Paid, only after approval
A paid run additionally requires `--paid`, an authorized `OPENAI_API_KEY`, confirmation of access to `REPLAY_SOL_MODEL` (defaults to `gpt-6-sol`), current standard input/output USD-per-million rates (`REPLAY_SOL_INPUT_USD_PER_MILLION`, `REPLAY_SOL_OUTPUT_USD_PER_MILLION`), and approved sub-caps `REPLAY_SOL_CAP_PENCE` and `REPLAY_LUNA_CAP_PENCE`. Their sum is the approved test maximum. There are at most 48 Luna and four Sol provider attempts. Each lane reserves before dispatch and keeps its conservative reservation on unknown settlement. Settle with returned usage; report any overrun rather than retry. No Oracle processing or actual draft publishing runs in the fixture.

Keep model calls off production. A live version would need a background planner job, verified pricing and a durable reservation ledger, independent of cognition. Do not carry this fixture's in-memory budget into live.
