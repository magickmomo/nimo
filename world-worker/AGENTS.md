# World Worker

- `src/index.ts` is Wrangler's entry point. `src/scheduled.ts` owns cron and background work; `src/http/world-router.ts` owns HTTP routing and the authorization boundary. `src/http/agent-mailbox.ts` owns public message handling and its KV fallback.
- `src/turn/tick.ts` gates and runs a turn. `src/decision/decide.ts` builds and validates the model request. `src/turn/execute-action.ts` executes the validated choice; the tick persists its outcomes, progress and audit.
- `src/journal/` owns event reads, writes and owner export; `src/workspace/documents.ts` owns virtual notes; `src/world/` owns position, state reads, control and snapshot assembly.
- Use `src/memory/index.ts` for experience evaluation, recall and consolidation; see the local memory guide.
- Public snapshots and R2 fallbacks must not include owner-only data, private conversations or traces. Keep the public mailbox separate from internal routes.
- D1 charges for rows scanned, not rows returned. Keep routine ticks and public endpoints bounded and indexed; check query plans or row counts when changing SQL. Keep action and memory budgets independent.
- Use local fixtures and stubs for tests. Do not run Wrangler against remote D1/R2, reset state or replay paid model calls during a refactor. For an approved deployment, use `DEPLOY_FROM_GITHUB.md` and verify the canonical `nimo-world` target, not the legacy 004 project.

- World 005 manual tests use `src/world-005/` and the separate local-only `wrangler.world-005.toml`; see [the preview runbook](../research/WORLD_005_PREVIEW.md). Never point this preview at the live save.
