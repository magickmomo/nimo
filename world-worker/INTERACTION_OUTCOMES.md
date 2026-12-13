# Interaction resources and outcomes

For the harvest and vending pilots, resource rules live in
`shared/world-model/interaction-resources.ts`. Costs come from the item
registry; a pure check returns a reason and a resource shortfall. The decision
context renders only blockers for actions already offered. It does not infer
preferences, hide actions or request an extra model call.

The executor checks the same resources with fresh state. Database guards still
recheck concurrent changes at write time; a failed transaction is not an
applied outcome. The menu remains responsible for visibility, adjacency and
ownership eligibility. Do not turn a state blocker into a historical warning
just because a prior attempt was blocked.

After a successful write, the action returns its own committed effects, such
as a crop replacing a ready plot or a purchase debiting coins. Do not compare
two full world snapshots: unrelated time-driven changes would contaminate the
result. Only causal deltas are recorded; for example a wearable purchase has a
coin delta and an ownership transition, not a bag delta. Existing episodic
records carry these engine observations without adding another database call.
No outcome-based recall or new policy is enabled by this change.
