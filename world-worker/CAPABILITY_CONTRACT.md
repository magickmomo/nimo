# Capability contract architecture

The actor's advertised choices, queue, planner milestones and committed results must not disagree. Do not add prompt exceptions to compensate for inconsistent capability state.

## Required standard

A capability contract is the authoritative, named domain definition consumed by the cognitive system. It is not a prompt instruction, goal, reward, universal state machine or new permission. Adopt the smallest applicable facets; do not create a generic controller to hide essential differences between domains.

| Facet | Responsibility |
| --- | --- |
| Identity | Use stable entity IDs and exact instance/revision references; bind newly created identities from trusted committed receipts. |
| Preflight and targets | Derive operation-specific targets and blockers from current observed state and shared rules. Advertise only feasible immediate choices (with the exact-action flag); distinguish remote capabilities, missing information and future dependencies. |
| Queue | Keep a valid immediate choice, prune impossible optional steps, and revalidate against current state before every step. A planning assumption is not a state transition. |
| Execution | Keep existing authoritative transactional checks, permission boundaries and atomic persistence. Menus and preflight cannot establish success. |
| Evidence | Match the operation, identity, exact revision and ordered committed receipt; reject failed, missing, unrelated or stale evidence. Preserve historical receipts and save compatibility. |
| Progress and recovery | Project verified milestones and current blockers consistently into actor/planner/replay. A failed plan remains a failure; recover at the next normal opportunity. Nimo chooses whether to continue, revise or abandon. |

Pure rules shared by the web and Worker belong in `shared/world-model/` (e.g. item registry and resource checks). Keep Worker-specific decision contracts in `src/decision/`; persistence and execution stay with their current owners. Use the typed preflight, evidence matcher and receipt-binding facets in [capability-contract.ts](src/decision/capability-contract.ts) when their shapes apply. Other domain-specific operations may retain their own types; do not invent a fake blocker for an evidence-only facet, or a fake receipt for a pure preflight. Unknown or absent observations are not evidence of an empty or ready target. Keep feature-named modules, not catch-all helpers.

## How to add or migrate a capability

1. **Read existing rules and find ownership.** Look for shared item, resource and world rules; identify the current planner, menu/schema, queue, executor, receipt and replay consumers. Record which facets apply and any legacy path deliberately left unchanged. Use a reduced actual trace fixture when fixing a live regression.
2. **Define one named contract.** New source modules in `src/decision/` use `<domain>-capabilities.ts` for preflight/targets or `<domain>-proof-contract.ts` for identity/evidence. Extend an existing module if the domain already has one. Do not add duplicate domain predicates to the consumers. Preserve the authoritative atomic execution conditions; document any unavoidable translation, such as SQL predicates, and test agreement.
3. **Wire all applicable consumers.** Use the same definition in the actor schema/menu, first-step and queue validation, executor preflight, planner progress, and captured offline replay. Existing persisted in-flight decisions and receipts must remain valid or fail safely. For a brand-new feature integration, verify legal remote discovery separately from executable local choices.
4. **Register conformance.** Add a same-basename `.mjs` adapter under `tests/capability-contracts/`; export a default object with at least one of `preflight`, `evidence` or `binding` fixture specifications consumed by the shared functions in [conformance.mjs](tests/capability-contracts/conformance.mjs). Optional `extra()` registers domain-specific checks. Follow the two existing adapters. For a preflight facet supply representative observed fixtures, independently expected operation-specific target lists, a blocked and available witness for each action, remote and changed-state cases. For evidence supply actual valid and invalid receipts, wrong identity/revision and unbound/failure cases as applicable; test binding without mutating historical evidence. Domain-only cases stay in the adapter or feature-specific tests. Run `npm run test:capabilities --prefix world-worker`.
5. **Test the real integration.** Extend existing isolated tick tests (e.g. [live-hourly.test.mjs](tests/live-hourly.test.mjs) and [full-world-prompt-cache.test.mjs](tests/full-world-prompt-cache.test.mjs)), with model replies stubbed and real state/receipt persistence. A correct pure helper alone is insufficient. Test both legal and impossible actions, stale queued steps and verified progress where relevant, plus the legacy flag path if retained. Compare live and replay on the same fixture. Do not use production state, paid inference or credentials.
6. **Review before release.** Run Worker typecheck and full tests; run web tests/typecheck for shared model changes. The existing Worker CI runs the capability gate explicitly and the full suite. Report exact test results and before/after request sizes if prompt context changes. Preserve budgets, safety, private owner data and voluntary goal selection. Do not merge/deploy or expand powers without approval.

### Worked reference: the next migration

For a future fruit-foraging contract, first find the shared item registry, fruit state and reachable tree IDs (do not invent a new stock counter). Derive the local pick targets from observed stock and free slots, have the queue and executor use those targets and independently recheck real stock/space at execution, then document which committed pick receipt can establish an intention milestone. Use a fixture with a stocked nearby tree, an empty tree, a remote tree and a full bag; change stock between queue selection and execution. Add the conformance adapter and an isolated real-tick receipt test. This is a guide, not a new feature or direction for Nimo.

### Enforcement and limits

The discovery test [capability-contracts.test.mjs](tests/capability-contracts.test.mjs) fails CI if any named contract has no matching adapter or an adapter is orphaned. The reusable suite checks positive/negative witnesses, offer/preflight agreement, scope, input immutability, exact receipt matching and binding. The regular Worker tests still check runtime integration. A filename gate cannot detect arbitrary duplicated logic, an incorrectly chosen domain boundary or an agent bypassing the naming convention; code review remains mandatory. Do not rewrite a legacy subsystem purely to make it look compliant. Migrate it as a coherent slice when modifying its behaviour.

## First vertical slices (29 December regressions)

- **Allotments:** `decision/allotment-capabilities.ts` projects operation-specific targets and blockers from the same observed garden inventory, plot stages and shared item-resource rules. Exact menus and schemas expose executable plot choices, the queue uses those targets and trims known impossible optional crop follow-ups, and execution revalidates against the current menu. The planner's milestone condition uses the same preflight. A successful action still requires the existing atomic D1 predicates and committed receipts; a preflight is not proof. Legacy diagnostics remain available only when the existing exact-action rollout flag is disabled. No new flag or paid call.
- **Websites:** `decision/website-proof-contract.ts` owns the milestone/usage identifier rules, opaque proof generation, receipt matching and deferred binding. A plan can request a stable website slug for publication and subsequent private-browser verification. When publishing commits, its private receipt binds later browser requirements to the actual immutable **release** commit (not the draft commit). Browser use records the private identity in the same transaction as its public opaque receipt. Old 24-character browser proofs remain valid. A browser receipt for a different slug or release cannot complete the new combined goal. No public source or private revision leaks and no migration is necessary: existing receipt identity storage is reused. For historical publish receipts, revision was the draft; new receipts record the release. Historic draft receipts and their opaque proof semantics remain unchanged.
- **Planner recovery:** failed plans are not counted as selected/completed, and no extra model request is made. A compact, bounded failure category is provided at the next normal planning opportunity; ordinary autonomous decisions continue in the meantime. We do not fabricate a replacement goal or relax evidence requirements.

## Regression gates

Use the actual 20:53 and 21:54 planner structure (publish, then open the reviewed pollinator-snapshot-reflection site) and 21:31/21:34 empty-plot actions. Verify successful publish and open through the real isolated tick, reject wrong release/slug and unbound/forged browser receipts, avoid duplicate creation, and verify no seedless planting in the exact menu. A valid plant then water continuation is still permitted; a stale/empty harvest tail is not. Test legacy menus and persisted in-flight resolutions.

## Follow-on migration

Keep each capability in a single named domain definition; share preflight/target generation, argument identity and evidence matcher. Migrate fruit, flowers, purchasing/sale and other interactions one domain at a time with an actual trace fixture and the same live/replay path. The executor's atomic database constraints remain the final authority and are not replaced by a cached menu. The design does not force a particular goal, add a new model, or expand powers.

The architecture itself grants no changes to budgets, provider selection, utility execution, production state or deployment.
