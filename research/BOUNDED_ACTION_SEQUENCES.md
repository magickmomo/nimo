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
