# World Worker

- `src/index.ts` is Wrangler's entry point. `src/scheduled.ts` owns cron and background work; `src/http/world-router.ts` owns HTTP routing and the authorization boundary. `src/http/agent-mailbox.ts` owns public message handling and its KV fallback.
- `src/turn/tick.ts` gates and runs a turn. `src/decision/decide.ts` builds and validates the model request. `src/turn/execute-action.ts` executes the validated choice; the tick persists its outcomes, progress and audit.
- `src/journal/` owns event reads, writes and owner export; `src/workspace/documents.ts` owns virtual notes; `src/world/` owns position, state reads, control and snapshot assembly.
- Use `src/memory/index.ts` for experience evaluation, recall and consolidation; see the local memory guide.
- Public snapshots and R2 fallbacks must not include owner-only data, private conversations or traces. Keep the public mailbox separate from internal routes.
- D1 charges for rows scanned, not rows returned. Keep routine ticks and public endpoints bounded and indexed; check query plans or row counts when changing SQL. Keep action and memory budgets independent.
- Use local fixtures and stubs for tests. Do not run Wrangler against remote D1/R2, reset state or replay paid model calls during a refactor. For an approved deployment, use `DEPLOY_FROM_GITHUB.md` and verify the canonical `nimo-world` target, not the legacy 004 project.

## Capability changes (mandatory)

Read [CAPABILITY_CONTRACT.md](CAPABILITY_CONTRACT.md) before editing capability behaviour. Use domain-named modules in `src/decision/` (new contracts use `<domain>-capabilities.ts` or `<domain>-proof-contract.ts`) and shared pure world rules where appropriate. Use the typed facets in `src/decision/capability-contract.ts` where applicable. Keep one preflight/target source and one evidence identity source; planner, schema/menu, queue, executor and receipt validation must agree. Recheck authoritative state atomically; preflight cannot certify success. Keep immediate offers, possible later dependencies, and unknown observations separate.

Register each contract with a same-named adapter in `tests/capability-contracts/`. Use the shared conformance helpers, positive and negative fixtures, and an isolated real-tick regression for changes to runtime integration. Run `npm run test:capabilities --prefix world-worker`, the full Worker tests and typecheck before merge. Explain any inapplicable facet, legacy boundary or unverified measurement in the PR. Do not weaken validation, add model calls, change budgets/permissions, or force a goal to satisfy a test.
