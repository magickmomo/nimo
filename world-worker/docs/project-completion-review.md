# Project completion review (opt-in)

Persistent project status is independent of the immediate bounded goal and hourly
receipt contract. With `PROJECT_COMPLETION_REVIEW_ENABLED=true`, an actor's
`update_project(status=completed)` submits an immutable claim and up to eight
candidate event IDs, rather than mutating the project to completed. Recent
successful receipts are collected from the already-loaded history; the author
can also name older evidence as `event:123` in the progress note. Repeated pending
submissions do not write another review; changing project notes or status
cancels the stale submission. Abandonment remains voluntary.

The same scheduled hourly planner call reviews at most one pending submission.
The original objective, claim, committed eligible receipts (primary-key
lookups), private browser observations where available, and actual planner
state are available to it. Its verdict and citations are validated separately
from the next hourly plan. No extra model call or budget is introduced.
The gate remains off when there is no pending review; failure, missing proof,
a malformed verdict, and stale leases fail closed. The private ledger records
the verdict, cited event facts and the original claim. Public project notes and
journal contain fixed status explanations, never private reviewer output.

- completed: closes the project atomically with a verified numbered receipt.
- needs_evidence: keeps the original goal and next step intact.
- revise: recommends reconsideration; it does not rewrite or abandon the goal.

The reviewer is semantic, not an oracle. An authentic receipt proves only the
action observed. Existing browser receipts without captured observations do not
show specific functionality; new browser sessions record bounded observed
text, errors, action count, storage-change flag and exact release identity.
Review of art quality remains limited to available observations. Deterministic
hourly milestones remain intact; this first gate does not automatically judge
unverifiable hourly goals. Long-term review history resides in the private
ledger, and the two latest resolutions enter the next planner context. No
unbounded event scans or per-turn extra database reads are added; submissions
and review reads are bounded. Optional history is compacted to fit the planner
request size; oversized reviews wait rather than buy a new call.

## Validation before enabling

- Run Worker typecheck and full tests.
- Matched isolated control/gate tests compare the identical unsupported
  completion claim with the feature disabled/enabled, using mocked model replies.
  They test the gate, not the model's semantic accuracy.
- Run a separately approved, budget-capped matched semantic evaluation on
  retained realistic examples with independently labelled expected outcomes
  (including draft-only, broken and stale-revision websites; actual functional
  tests; goal achieved by a different path; supported/unsupported research
  conclusion; actual current counters; finished artwork vs quality claims;
  fabricated/unrelated refs). Compare false approvals, false rejections,
  malformed outputs, input tokens and cost. Retain raw outputs privately.
- Assess representative actor and full planner request tokens with the feature
  on/off; byte counts in the integration tests are an offline proxy only.
- Only after review, apply migration 108 using the canonical live deployment
  procedure, enable the flag independently, and observe pending reviews and
  project closure rates. Keep the feature flag false until explicitly approved.
