# Running the isolated World 005 preview

The first slice is a local, server-authoritative test garden. It does not change
`/world`, `/world/lab/005`, existing Workers, D1, R2, budget configuration or alarms.
The only persistent dependency is a local Durable Object save. Its route is off
by default and has no production upstream. Do not deploy the local Wrangler config.

## Run it

Install dependencies using `npm install --prefix world-worker` and
`npm install --prefix web`. In two terminals, from the repository root:

```sh
# Use a throwaway, local-only token. Keep the bind address loopback.
cd world-worker
npx wrangler dev --config wrangler.world-005.toml --local --ip 127.0.0.1 --port 8787 \
  --persist-to .wrangler/world-005-local --var W005_LOCAL_TOKEN:local-garden-test
```

```sh
WORLD_005_LOCAL_VIEWER=1 npm run dev --prefix web -- --hostname 127.0.0.1
```

Open `http://127.0.0.1:3000/world/preview/005`. This Three.js view polls the
Worker's public snapshot and interpolates the last server-validated route.
It cannot send a turn. Use the local API to run one manually:

```sh
curl -sS -H 'Authorization: Bearer local-garden-test' http://127.0.0.1:8787/observe
curl -sS -H 'Authorization: Bearer local-garden-test' -H 'Content-Type: application/json' \
  -d '{"id":"first-walk","observationVersion":0,"choice":{"name":"walk","target":{"x":1,"y":1}}}' \
  http://127.0.0.1:8787/turn
curl -sS -H 'Authorization: Bearer local-garden-test' http://127.0.0.1:8787/audit
```

Coordinates are zero-based in the local API. Use the current observation
version each time. Replay the same ID, action and version to get the original
receipt without repeating the turn. Keep the same persist directory across
restarts to resume; use a different local directory for a new test. After 250
attempts, start a fresh test directory rather than changing the live budget.

From (1,1), plant and water the patch at (1,2), then harvest five minutes after
watering. Sell the turnip while still beside the shop, walk to (5,2), and unlock
(6,2). Either (2,2) or (4,4) can hold the starter sapling; stand beside the
chosen tile first. Crop stages follow the server clock even with the browser closed.

## How to plug Nimo into another world

Keep the same cognition implementation, not a copy or a new personality. One
process hosts it; each world supplies an adapter for perception, its action
menu, validation and verified outcomes. The brain returns a *proposal*. Only
the world engine can execute it against a save version. Store the brain's
mutable memory, journal and intentions per world/save, not per browser or as a
global memory pool. New World 005 saves start empty; resumes retain their own
memories once the real memory adapter is connected.

The first slice implements this boundary as `prepareBrainTurn` with a
deterministic test choice. It does **not** yet connect the real cognition or
memory system. The existing decision builder still embeds live-world prompt
text, navigation assumptions and tool descriptions; passing a new map to it
isn't enough. The next integration should inject the world-specific system
sections and action schema into the existing builder, preserving the live
defaults and validating a fixture of the existing model payload. Point the
existing recall and consolidation modules at an independently provisioned,
blank store using the same schema. Run a capped local fixture that forms a
memory, restarts, recalls it, and proves that a planted old-world sentinel
never enters a World 005 prompt. No production memory import or engine rewrite.

## How to audit a decision

The private local `/audit` returns the observed save version, position and offered actions, selected
action, validated path, outcome/rejection, coin/water/land changes and
applied version per turn. It is separate
from the public snapshot. Next, link the existing exact-input audit, memory
evidence IDs, budget/pacing and reported token usage to the same turn ID.
Record the model's tool call, then the engine's validation and state delta
separately. That makes a missing capability, irrelevant memory, budget pause,
bad model choice and rejected execution distinguishable without claiming to
read the model's hidden reasoning. Replay captured inputs with a stub model
before paying to reproduce behavior. Keep inputs private, exclude credentials,
and bound audit retention and database reads.

Out of scope for this slice: real brain turns, memory formation/restart
verification, durable cognitive storage provisioning, autonomous scheduling,
private hosted preview, finished assets, audio and reactive grass.

## Hosted visual test

The separate `test/world-005-vercel` branch enables only a protected, read-only
Vercel replay. Its four snapshots are generated on the server with the actual
garden rules and a simulated clock. This branch doesn't connect to a Worker,
store a save, or call the model. The production-backed routes return 404 on
this preview. Do not merge this deployment branch into main.

To test the hosted mode locally, set `VERCEL_ENV=preview` and
`VERCEL_GIT_COMMIT_REF=test/world-005-vercel` before starting Next. Open
`/world/preview/005` to select stages. The manual Worker instructions above are
for the development branch.
