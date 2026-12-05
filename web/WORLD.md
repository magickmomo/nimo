# Nimo's World — architecture and development history

The world is the website's primary experience. The homepage `/` redirects to `/world`. This document contains historical implementation notes; early sections describe earlier versions and may no longer match the current UI. The independent legacy companion, poetry and art studio website pages have been removed. The ESP32 queue remains pending a hardware-dependency audit.

## Current entry points
- `web/app/world/page.tsx` composes the dashboard. Map and camera are in `world-stage.tsx` and `use-world-camera.ts`; polling and journal pagination have separate modules.
- `web/app/api/world/` is the server-side Worker proxy; owner actions require a verified session.
- `world-worker/src/index.ts` wires the Worker, `scheduled.ts` owns cron, and `http/world-router.ts` handles requests.
- `world-worker/src/turn/tick.ts` coordinates a turn, while `decision/decide.ts` and `turn/execute-action.ts` own the model request and action execution.
- `shared/world-model/` owns the reusable layout-driven map; the Worker keeps its hidden gameplay effects server-side.

The sections below describe earlier iterations. For active deployments start with [the Worker deployment guide](../world-worker/DEPLOY_FROM_GITHUB.md).

## Setup
1. Create a free [Cloudflare account](https://dash.cloudflare.com/) if needed. In a terminal, from the repo's `world-worker` directory, run `npm install`, then `npx wrangler login`.
2. Run `npx wrangler d1 create nimo-world`; record the database ID returned.
3. Copy `wrangler.toml.example` to `wrangler.toml`; replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` with the ID returned. Leave the cron as `* * * * *`.
4. Create a long, random secret for internal access and a separate owner token.
5. Set Worker secrets:
   ```sh
   npx wrangler secret put OPENAI_API_KEY
   npx wrangler secret put WORLD_INTERNAL_SECRET
   ```
6. Deploy once with `npm run deploy`. Apply the schema with `npm run db:migrate`. The migration is idempotent.
7. In the existing Vercel project for `web`, set server-side environment variables:
   - `WORLD_WORKER_URL`: deployed Worker URL (`https://nimo-world.<subdomain>.workers.dev`)
   - `WORLD_INTERNAL_SECRET`: same secret set in the Worker
   - `WORLD_OWNER_TOKEN`: a **different** randomly generated secret
8. Build and deploy the Next.js app with the new World page. Open `/world`.
9. Verify the first minute produces a decision. Refreshing the page only reads state; it does not call the AI.

## Usage limits and privacy
- Workers + D1 offer free quotas, but OpenAI API usage may be billed. The default 1440 model calls/day is the **maximum** for a successful 1-minute schedule, not a guarantee of free usage. Set a provider spending limit before activating.
- Change `MAX_DAILY_AI_CALLS` in `wrangler.toml` to a smaller number (for example 60) if you want a low-cost trial. The once-per-minute schedule remains, but AI decisions pause after the cap.
- The dashboard's journal is publicly readable if the website is publicly accessible. Don't send private information.
- The tick accepts one action per turn; `ACT` can only make a written proposal, not execute arbitrary code. `REQUEST` cannot grant permission.
- Model-generated monologue is a *public journal*, not an LLM's hidden reasoning.
- The primary seed and permissions are protected from agent self-modification. Beliefs and self-description can evolve. This is not model-weight training.
- No external email, social, monetary, or GitHub access is granted.
- Use an isolated Cloudflare account/project if separation becomes important later; no extra email required now.
- The Worker uses an atomic due-time claim; failed model calls can cause a missed decision. Logs and state remain persistent.

## Verification
Run `cd web && npm run typecheck && npm run build` plus `cd world-worker && npx tsc --noEmit`. This PR has not been deployed or runtime-tested.

## Sleep / Wake control
A separate settings page is available at `/world/settings`.
The owner must enter the existing `WORLD_OWNER_TOKEN` to pause or resume.
The Worker persists `autonomous_enabled` in `world_control` (D1).
When paused, the scheduled trigger still fires, but returns before requesting an AI decision. No state or journal data is deleted.
If a decision has already started when sleep is selected, that request may still incur model usage; the Worker checks the pause state again before saving its result.

**Existing database: migrate before deploying the new Worker**, from the `world-worker` directory:

```sh
npx wrangler d1 execute nimo-world --remote --file=migrations/002_world_sleep.sql
npm run deploy
```

Then deploy the web app from the corresponding Git branch or merge to main and redeploy Vercel. The same `WORLD_OWNER_TOKEN`, `WORLD_WORKER_URL`, and `WORLD_INTERNAL_SECRET` are used, so no additional secrets are needed.

Confirm pause with:

```sh
npx wrangler d1 execute nimo-world --remote --command "SELECT autonomous_enabled, updated_at FROM world_control WHERE id=1;"
```

Value `0` means sleeping, `1` means awake.

## v0.2 — one real tool: write_document

Nimo can create or replace plain text files in a **virtual workspace** stored in Cloudflare D1 (not a Worker filesystem or GitHub repository). Each document has a path, content, revision, and timestamps. There is no shell, filesystem, network, or code execution access.

Before deploying the new Worker, apply the additive migration from `world-worker/`:

```sh
npx wrangler d1 execute nimo-world --remote --file=migrations/003_documents.sql
npm run deploy
```

Then merge/deploy the matching Next.js website to see the **Workspace** section on `/world`. No new secrets or Vercel environment variables are needed.

**Limits:** 12 documents total; 2,000 characters each; filenames like `notes.txt` or `story_01.txt`. Updating a filename replaces its whole content and increases its revision (there is no revision-history storage yet). Document content is provided back to the AI on future decisions. Thus the request size remains bounded, but can grow by up to 24,000 characters from the workspace. Consider pruning/summarising before expanding limits.

**Execution:** The model returns an optional structured `toolCall`, the Worker validates the call, writes it to D1, verifies the saved row and logs a `WRITE_OK` or `WRITE_ERROR` event. The model should not claim the operation succeeded before it sees the event on a subsequent decision.

**Privacy:** Like the public journal, workspace contents are returned by the existing public `/api/world` route. Do not store private data in the workspace. Sleep/Wake controls are unchanged: if Nimo is sleeping, no model call or write is initiated.

**Testing:** With Nimo asleep, run the migration and deploy. Wake him from World Settings, then check for `WRITE_OK` entries in the journal and open a document under Workspace. The write tool is only invoked if Nimo decides to use it. This change hasn't been run against a live D1 database in development.
