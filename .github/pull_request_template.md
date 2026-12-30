## Summary

## Verification

- Tests and typecheck (commands, results, any pre-existing failures):
- Prompt/input budget comparison if cognitive context changes:

## Capability architecture review (required for capability changes; otherwise N/A)

- [ ] Read `world-worker/CAPABILITY_CONTRACT.md`; named the domain contract, applicable facets and any legacy boundaries.
- [ ] Reused existing shared world rules; no independent copies of prerequisites, targets or evidence matching.
- [ ] Planner, schema/menu, queue, executor and live/replay consume consistent facts; remote/dependent choices and unknowns are distinguished.
- [ ] Authoritative execution rechecks state atomically; only committed identity/revision-specific evidence qualifies as success.
- [ ] Added/updated matching conformance fixtures and real isolated-tick regression tests (positive, negative and changed-state cases as applicable).
- [ ] Preserved historical saves, privacy, permissions, autonomy, models and budgets; no paid replay or production writes without approval.

Describe any inapplicable facet or unverified item rather than checking it off.
