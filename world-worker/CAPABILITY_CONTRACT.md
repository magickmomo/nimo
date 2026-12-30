# Capability contract migration

The actor's advertised choices, queue, planner milestones and committed results must not disagree. Do not add prompt exceptions to compensate for inconsistent capability state.

## First vertical slices (29 December regressions)

- **Allotments:** `decision/allotment-capabilities.ts` projects operation-specific targets and blockers from the same observed garden inventory, plot stages and shared item-resource rules. Exact menus and schemas expose executable plot choices, the queue uses those targets and trims known impossible optional crop follow-ups, and execution revalidates against the current menu. The planner's milestone condition uses the same preflight. A successful action still requires the existing atomic D1 predicates and committed receipts; a preflight is not proof. Legacy diagnostics remain available only when the existing exact-action rollout flag is disabled. No new flag or paid call.
- **Websites:** `decision/website-proof-contract.ts` owns the milestone/usage identifier rules, opaque proof generation, receipt matching and deferred binding. A plan can request a stable website slug for publication and subsequent private-browser verification. When publishing commits, its private receipt binds later browser requirements to the actual immutable **release** commit (not the draft commit). Browser use records the private identity in the same transaction as its public opaque receipt. Old 24-character browser proofs remain valid. A browser receipt for a different slug or release cannot complete the new combined goal. No public source or private revision leaks and no migration is necessary: existing receipt identity storage is reused. For historical publish receipts, revision was the draft; new receipts record the release. Historic draft receipts and their opaque proof semantics remain unchanged.
- **Planner recovery:** failed plans are not counted as selected/completed, and no extra model request is made. A compact, bounded failure category is provided at the next normal planning opportunity; ordinary autonomous decisions continue in the meantime. We do not fabricate a replacement goal or relax evidence requirements.

## Regression gates

Use the actual 20:53 and 21:54 planner structure (publish, then open the reviewed pollinator-snapshot-reflection site) and 21:31/21:34 empty-plot actions. Verify successful publish and open through the real isolated tick, reject wrong release/slug and unbound/forged browser receipts, avoid duplicate creation, and verify no seedless planting in the exact menu. A valid plant then water continuation is still permitted; a stale/empty harvest tail is not. Test legacy menus and persisted in-flight resolutions.

## Follow-on migration

Keep each capability in a single named domain definition; share preflight/target generation, argument identity and evidence matcher. Migrate fruit, flowers, purchasing/sale and other interactions one domain at a time with an actual trace fixture and the same live/replay path. The executor's atomic database constraints remain the final authority and are not replaced by a cached menu. The design does not force a particular goal, add a new model, or expand powers.

No changes to budgets, provider selection, utility execution, production state or deployment.
