# World Worker

- `src/index.ts` is the Wrangler entry point and still owns tick orchestration, action dispatch and routing. `src/decision/decide.ts` builds and validates the model request; the tick owns reads, outcomes and audit persistence. `src/journal/` owns event reads and owner export; `src/workspace/documents.ts` owns virtual notes; `src/world/` owns position, state reads, control and snapshot assembly.
- `src/memory/index.ts` is the public entry point for experience evaluation, recall and consolidation; see the local memory guide.
- Preserve the server-side authorization boundary. Public snapshots and R2 fallbacks must not include owner-only data, private conversations or traces.
- D1 charges for rows scanned, not rows returned. Keep routine ticks and public endpoints bounded and indexed; check query plans or row counts when changing SQL. Keep action and memory budgets independent.
- Use local fixtures and stubs for tests. Do not run Wrangler against remote D1/R2, reset state or replay paid model calls during a refactor. For an approved deployment, use `DEPLOY_FROM_GITHUB.md` and verify the canonical `nimo-world` target, not the legacy 004 project.
