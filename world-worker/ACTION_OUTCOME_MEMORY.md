# Action outcome memory (experimental, off by default)

Actions can emit a verified outcome after mutation, or a typed blocker observed
without mutation. Meal effects are measured, not fruit rules. Crop identity is
separate from its plot. A shop quote or cancellation is not a sale. Do not add
generic execution errors to this layer or use it for ongoing project state.

With `ACTION_OUTCOME_MEMORY=true`, the Worker upserts one small D1 record keyed
by action, target and relevant condition; the latest eligible event is the
evidence link. Older or repeated writes cannot increment the count, and
boundary-limited meals do not replace an informative observation. There is no
automatic production backfill. Apply migration 048 before any approved rollout.
Disable the flag to stop both new writes and recall; no destructive rollback is
needed.

At low fullness, only measured effects for offered meals are considered. At
harvest, a full-bag memory can be paired with a prior sale of a currently carried
item when the known store is reachable. These are historical facts, not current
permissions. There is one indexed lookup of at most 16 keys only on eligible
model turns, never on queued steps. At most two short facts replace ordinary
recall (never the critical slot); if there isn't room, nothing is added. This
checks replacement space in bytes, not exact provider tokens.

Offline test: `node --test tests/action-outcome-recall.test.mjs`. Set
`NIMO_ACTION_RECALL_PAYLOADS` to a temporary path to capture the synthetic
baseline and treatment payloads (text plus tool schemas). Before enabling this
flag anywhere live, check representative actual input counts against 6,000 and
run a matched behavior replay measuring first fruit eaten, time to a verified
fullness gain, and whether a harvest blocked by bag space subsequently succeeds.
No replay using paid calls or production state is part of this change.

## Lifecycle checks

`node --test tests/action-outcome-lifecycle.test.mjs` starts with an empty
action-outcomes table. Real Worker actions write episodes and the keyed
projection. The test deliberately performs unrelated turns, copies and
reopens SQLite, and compares the same saved state with and without recall.
Meals are not present in the later recent-event slot. The garden fixture
records a blocked harvest and a settled flower sale, verifies the past blocker
is not shown when the bag has space, then recalls the facts at another ready
plot when the bag is full again. No pre-action notices are wired in.

Model replies are scripted; these tests verify capture, persistence and
retrieval, not whether a model autonomously learns or chooses better.
