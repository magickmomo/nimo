# Bounded action sequence prototype

Off by default. Set `ACTION_SEQUENCES=true` only in an isolated Worker to let
the existing reasoning-model call select `plan_actions` with one, two, or
three related steps. Single-action decisions still work. The prototype covers
object travel, picking/eating fruit, buying, planting, watering, harvesting,
and selling. It cannot queue the Oracle, messages, posts, or arbitrary tools.

One action runs per normal tick. The first must be available immediately;
each later step is checked against the newly built action menu and goes
through the same executor as a standalone action. A failed result, a newly
critical need, an incoming visitor message, a manual pause, or a five-minute
expiry ends the remainder. Executed actions are not rolled back. A queued
step is removed durably before trying it, so a crash won't automatically
replay it. The plan is absent from public snapshots.

Run `node --test world-worker/tests/action-sequence.test.mjs` (Node 24).
Tests stub the model, not game actions. They count requests and exercise
real local Worker ticks with an in-memory database. No live calls or changes
to production settings are needed. Before enabling outside a local test,
compare against single-action control on the same initial world, model and
budget: sequence acceptance, completed steps per call, failure/replan rate,
need interruptions, reads per cycle, and full prompt token use.

## Capped stall planner

This evaluation branch leaves both features off. On a disposable world, compare normal
Luna, Luna with `ACTION_SEQUENCES=true`, and Luna plus `STALL_PLANNER=true`.
Planner also requires `INTENTION_PROGRESS=true`, the API budget and its current rollup
triggers. Do not enable either flag on production just to run the comparison.

- A proposal becomes eligible after the last two consecutive turns produced the same
  verified failure for an action still offered now. Normal turns and valid saved steps
  never call Astra. Visitors, critical needs and pending shop quotes stay on the normal
  path. A quote created by a plan only carries an explicitly proposed valid confirmation.
- The planner **replaces** a normal decision, not a second model call in the same turn.
  It sees the blocker once, along with current bag counts, immediate choices and reachable
  objects. Steps use the same execution and validation as ordinary tools.
- One Astra dispatch per UTC day, **12p/day and £1/calendar month** in a separate ledger,
  reserved atomically before dispatch. Price basis: OpenAI Standard short-context
  `gpt-6-astra` ($10 input, $12.50 cache writes, $50 output per million, checked
  8 December 2026); the reservation uses the higher input rate for all input plus the
  existing tax/FX buffer. Max 600 output tokens; whole serialized request plus 1,024
  bytes of framing must fit within 5,000 bytes as a conservative input-token bound.
  Successful responses settle from metered usage; missing usage and uncertain failures
  retain their entire reservation. Actual pricing/account access have not been tested
  against the live API. If preflight is blocked, Luna takes the turn as normal. An
  already-dispatched Astra request is never retried with Luna in the same turn.
- Score time and paid calls to the **first verified step that removes the blocker**,
  whether he then resumes the goal, and spend per recovery. Report actual usage and
  savings separately; a longer plan or a change in action alone is not success.
