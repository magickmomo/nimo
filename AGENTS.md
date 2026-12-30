# Working on Nimo’s Garden

- `web/`: Next.js site. Start with `app/world/page.tsx` for the garden and `app/api/world/` for its proxy routes.
- `world-worker/`: live simulation, Worker routes, scheduling, D1 migrations and tests. Read its local instructions before changing runtime behaviour.
- `shared/world-model/`: pure world rules used by both apps; see its README for ownership.
- `auth-worker/`: separate sign-in Worker. `research/` and `experiments/`: architecture notes and experiments, not production defaults.

Keep the web and Worker deployables independent. Fix shared rules once, in the model; don't move persistence, network calls or UI into it. Prefer feature-named modules over catch-all helpers. Preserve public API shapes, old save compatibility and current behaviour in a refactor.

Run the changed app's tests and typecheck from the repo root: `npm test --prefix world-worker`, `npm run typecheck --prefix world-worker`, and the same commands with `--prefix web` for shared or web changes. Report unrelated failures separately. Don't deploy, reset a world, change budgets or start paid experiments unless requested.

## Nimo’s decision prompt budget

- For every LLM call used to choose an action or think, aim for **4,000–6,000 input tokens** and treat **6,000 as the ceiling**. Count the whole request: instructions, world state, recent history, recalled memories, and tool definitions/schemas. Don’t pad a shorter prompt. This is an input-token limit, not an output limit or a memory-consolidation budget.
- Before merging a change that affects decision context, compare total input tokens before and after on representative turns, including one with a fuller context or tool menu. Prefer measured input-token usage; if estimating offline, label it. If a representative request exceeds 6,000 tokens, compact or replace existing context rather than stacking on more. Don’t raise the ceiling or add a separate model call to break a loop without explicit approval.
- When investigating repetition, test one change at a time against a baseline with the same world state, model, and budget. Prefer clearer observed outcomes over instructions that force Nimo to change goals or pick particular actions. If a change doesn’t help, report it rather than layering on more rules.

## Capability architecture (required for new or changed world capabilities)

Before adding or materially changing a Nimo capability, read [world-worker/CAPABILITY_CONTRACT.md](world-worker/CAPABILITY_CONTRACT.md) and the local Worker instructions. Reuse the named domain contract and shared world rules; do not replicate prerequisites, target identity or completion evidence in prompts, menus, queues and validators. Add or extend conformance and isolated-tick regression tests in the same PR. Legacy domains are migrated incrementally, not exempt from review when changed. Do not expand permissions or prescribe Nimo's goals to make a test pass.
