# Running World 005

World 005 runs in its own Worker and Durable Object save. Its D1 database uses
the existing Nimo event, episodic, semantic, reflective and object memory
schema. It starts empty. The Three.js viewer polls the public snapshot.
The Worker takes turns and advances crops without a browser.

The feature deployment lives on `feature/world-005-playable`. The GitHub
workflow provisions the isolated Worker and memory database. Vercel builds the
viewer at `/world/preview/005`. The deployment requires a model credential
(`WORLD_005_OPENAI_API_KEY` or an existing repository `OPENAI_API_KEY`) for model
decisions. The Worker starts with manual operation. Cognition uses the shared
budget ledger and UK waking-day pacing. Memory review has its own allowance
and uses the existing hourly or six-event eligibility threshold. A preview
save supports up to 250 turns and 250 model attempts.

## Local setup

Install dependencies with `npm install --prefix world-worker` and
`npm install --prefix web`. Start the Worker from `world-worker/`:

```sh
npx wrangler d1 migrations apply nimo-world-005-preview --local \
  --config wrangler.world-005.toml --persist-to .wrangler/world-005-local
npx wrangler dev --config wrangler.world-005.toml --local --ip 127.0.0.1 --port 8787 \
  --persist-to .wrangler/world-005-local --var W005_LOCAL_TOKEN:local-garden-test
```

For model turns, set `W005_OPENAI_API_KEY` in the ignored local `.dev.vars`.
From the repository root, run
`WORLD_005_LOCAL_VIEWER=1 npm run dev --prefix web -- --hostname 127.0.0.1`
and open `http://127.0.0.1:3000/world/preview/005`.

```sh
curl --fail-with-body -H 'Authorization: Bearer local-garden-test' \
  -H 'Content-Type: application/json' -d '{"id":"first-decision"}' \
  http://127.0.0.1:8787/brain-turn
curl --fail-with-body -H 'Authorization: Bearer local-garden-test' \
  'http://127.0.0.1:8787/audit?id=first-decision'
```

Use the same persist directory to resume both the physical save and cognitive
history. For a test fixture, `POST /turn` with a unique ID, current
`observationVersion` and `choice`. Model turns take an ID only. A successful
repeat returns the original receipt. Reusing an attempted model ID after an
interrupted or invalid provider call will not make a second model request.

## Auditing

A private turn audit shows the exact model request, included memories and
evidence IDs, offered actions, selected action, server outcome and token usage.
The private audit index shows the turn history and the budget and memory counts.
Each physical or mental result is committed to the save before its event
is copied into D1. A restart can resume this copy with the original event ID.
All consolidation and recall queries use the dedicated World 005 binding.

Use the GitHub workflow's manual `brain-turn` or `consolidate` operation on the
feature branch when its workflow is available for dispatch. With a dedicated
`WORLD_005_PREVIEW_TOKEN` configured, the same operations are available directly
against the preview Worker. Regular public polling reads the Durable Object
snapshot and does not query the memory database.

## Reference layout

The viewer frames a 6×6 owned garden inside a one-tile grey rim. The shop
occupies the northwest 2×2, the bench is northeast, the fruit tree is southwest,
Nimo starts near the centre, and the four prepared plots form a 2×2 east of him.
The well and chest remain available. The rim shows future expansion space;
the marked east square remains the only purchase in this build. Loading an old
preview save remaps its starter plots and overlapping plants without resetting
inventory, ownership or cognitive history.
