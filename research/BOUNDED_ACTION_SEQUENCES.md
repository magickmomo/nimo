# Bounded action sequence prototype

The canonical Worker opts in via `ACTION_SEQUENCES=true`. The existing
Luna call can select `plan_actions` with one, two, or
three related steps. Single-action decisions still work. The prototype covers
object travel, picking/eating fruit, buying, planting, watering, harvesting,
and selling. It cannot queue the Oracle, messages, posts, or arbitrary tools.

The first step is an exact choice from the current menu. Later targets are
not limited to what is available before the first step runs; each later step is checked against the newly built action menu and goes
through the same executor as a standalone action. A failed result, a newly
critical need, an incoming visitor message, a manual pause, or a five-minute
expiry ends the remainder. Executed actions are not rolled back. A queued
step is removed durably before trying it, so a crash won't automatically
replay it. The plan is absent from public snapshots. Sign in as an admin and
open **Details → Diagnostics & controls → Action queue** to see the remaining
steps and the last proposed plan. The last proposal is not an execution log.

The independent, off-by-default `FAST_ACTION_QUEUE=true` flag allows the next
validated queued step after a two-second action interval. The ordinary
30-second model cooldown still applies after the queue finishes or stops
early. The existing scheduler polls faster only for a pending step or
journey. The canonical Worker enables both flags. No stronger model, new API budget, or
additional paid call is used to build a plan.

Offline matched watering replay (instant travel as in the current Worker):
four completed actions in 90 seconds with four simulated model calls; four in
90 seconds with a normal queue and two calls; four in 34 seconds with the fast
queue and two calls. SQLite read statements through watering: 163 / 165 /
153 respectively. These are statement counts, not live D1 billed rows; faster
queues may still do more database work per hour if Nimo completes more turns.
The opening full-bag and empty-can requests were estimated at 5,215 and 4,945
input tokens including schemas and a 384-token allowance, up from 5,060 and
4,811. Fixtures test execution and pacing, not what the model will choose.

Run `node --test world-worker/tests/action-sequence.test.mjs` (Node 24).
Tests stub the model, not game actions. They count requests and exercise
real local Worker ticks with an in-memory database. No live calls or changes
to production settings are needed. Before enabling outside a local test,
compare against single-action control on the same initial world, model and
budget: sequence acceptance, completed steps per call, failure/replan rate,
need interruptions, reads per cycle, and full prompt token use.
