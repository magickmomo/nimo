# Goal progress without repeated examples

**What the live traces showed.** The compact Luna request already carries just
one recent event. A second field independently carries up to five goal-progress
attempts, sometimes all `rest`, even after the goal closes. The engine logs
rest as a successful action; that is not evidence that repeated rests are
advancing anything. Live also showed weak finish lines: an art-and-rest goal
closed on a hang alone, while a goal to obtain amber fruit closed on a red pick.
These are separate failure modes. A timed pause reduced calls in a matched run,
but the timed-only arm spent 26 of 30 simulated minutes resting.

**Keep the roles distinct.**

- Stable world and capability descriptions tell Luna what the garden is. The
  live state supplies current needs, offered actions and relevant opportunities.
- Luna chooses a meaningful goal and what would count as enough, or leaves
  deliberate downtime unstructured. Luna still chooses each action. It need
  not switch activities while legitimately making progress.
- The engine retains action receipts, exact attempts and evidence, checks
  available actions, and marks completed or stalled goals separately. Receipt
  predicates should match the stated scope, including a specific subject or
  amount where verifiable. An action succeeding is not itself goal progress.
- The decision request shows the existing one recent event, current goal and
  remaining criteria, and compact numeric bookkeeping. Do not re-tell the
  same sequence in several prompt fields. Long-term memory can bring back an
  independently useful fact; it does not need to repeat the immediate journal.
- With no active goal, a failed/stale contract should not invent a new goal.
  If prompt de-duplication is not enough, test a separate engine-driven review
  trigger for repeated attempts **without new progress**, not a ban on rest or
  a requirement to rotate activities.

**Single-variable candidate.** `AGGREGATE_GOAL_PROGRESS=true` replaces the compact
prompt's attempt array with counts by action over the same short engine window.
Both arms keep the existing single recent event, status tallies, bounded goal
state, schema, cache prefix and citation rules. No state migration, energy
mechanic, change to replayed actions or change to the paid model call count
required by the engine. Flag defaults off.

**Behavioural test.** First check that archived looping inputs only change in
the attempt field. Then replay matched arms from the same looping and
progressing states, holding model, world clock and rules fixed. Include rest,
repeated paused-project edits, and a normal multi-step goal. Compare longest
same-action *no-progress* streak, time to a verified different outcome after
completion or stall, goal completions that match the stated goal, and preserved
progress on the normal goal. Count ordinary and failed attempts separately;
measure accepted actions and cost as guardrails. A reduction in rests that
only moves the model into note edits or inspection is not a win. If the control
does not loop, that fixture does not test loop-breaking. Repeat across snapshots
before considering a live rollout.
