# Memory feature

Use `index.ts` from outside the feature. Inside it, import the specific module so dependencies remain visible and acyclic.

- Decision context: `experience-context.ts` summarizes recent events; `personal-memory-recall.ts` ranks long-term candidates; `consolidated-memory.ts` owns their storage queries. `historical-memory.ts` is an explicit search, not routine recall.
- Verified outcomes: `experience-evaluator.ts` records observed consequences without choosing actions; `object-memory.ts` stores observations and notes about individual objects.
- Review: `personal-memory-consolidation.ts` acquires the lease, runs the review, and commits the memories and cursor together. `validate-memory-proposals.ts` decides which evidence and proposals are eligible. Keep Oracle research separate from lived memories.

Preserve bounded reads, stable evidence IDs and the independent review budget. Keep owner diagnostics separate from public snapshots. Test with local fixtures; do not rewrite saved world memories to test a code change.

- Need-based recall reads engine-produced `outcome_json.needEffects`, linked through established memories, never the wording of a memory. An entry identifies a subject, meter, before/after values on a 0–100 scale, and whether the meter hit a boundary. For new items or activities, provide the same subject ID in the world's carried or known options; no new recall rule is needed. Keep true observations distinct from predicted effects and preserve compatibility with old measured meals.
