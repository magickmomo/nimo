# Nimo’s integrated decision queue (offline prototype)

**Purpose:** more completed activities for the same model budget, not more busywork. One call returns one immediate decision plus zero to two typed follow-ups. The number of entries is the plan length. No free-standing “plan” option in the prototype. Nimo selects every step; the engine does not choose his goals, infer additional actions, or replace unavailable targets.

## Action audit

| Policy | Actions | Why / runtime boundary |
| --- | --- | --- |
| Can chain and be queued | `travel_to_object`, `pick_fruit`, `pick_flowers`, `plant_wildflower_seed`, `discard_fruit`, `discard_wildflower`, `take_can`, `fill_can`, `plant_seed`, `water_plot`, `harvest_crop` | Explicit known object/item/plot/direction; check the live menu and execute through ordinary position, stock, capacity and plot validation. Garden jobs that need growth or other waiting end the plan if the next step is not already possible. |
| Can be queued as the last step only | `eat_fruit`, `buy_item`, `sell_item` | Eating changes a need; a purchase can open capabilities; a sale may open a new quantity quote instead of selling. No automatic follow-up after any of them. |
| Single: location or outcome needs review | `travel_to`, `inspect`, `inspect_discovery_marker`, `read_document`, `search_memory`, `ask_oracle`, `inspect_artwork` | Free-coordinate travel has a different journey contract. Inspection/retrieval/research is useful because Nimo receives new information; stop and let him use it. |
| Single: quote, state, or authorship | `confirm_sale`, `cancel_sale`, `rest`, `remember_object`, `create_project`, `update_project`, `write_document`, `expand_world`, `propose_discovery_marker` | Evaluate a live quantity quote rather than predicting it; rest and authored/state-changing work should not have a pre-written tail in this pilot. |
| Single: art, code, or private draft | `start_sketch`, `draw_strokes`, `review_sketch`, `set_sketch_paper`, `undo_sketch_stroke`, `finish_sketch`, `hang_artwork`, `write_code_draft`, `draft_social_post` | Drawing already batches up to eight strokes. Keep feedback, partial saves, finished-work IDs, and private draft safeguards separate from execution of a queue. Only consider `draw → finish` in a later test with a full-save receipt and explicit chosen finish. |
| Single: deliberation and communication | `think`, `remember`, `request`, `write_journal`, `update_intention`, `reply` | One model decision deliberately ends the turn. A pending visitor message or hunger recovery using a restricted menu is still a single-step interruption. Historical Observe is not a selectable action. |

## Execution and test gates

- First step has the same native action schema, including exact offered targets. Future steps must be on the explicit audited allowlist. Validate all syntax before the first side effect; check future availability before execution, not against the first turn’s location.
- Inspect before picking if stock knowledge isn’t available. For `pick → eat`, do not eat an older item or substitute a different fruit: use the specific matching item the pick returned. Missing receipt or wrong fruit stops the queue.
- Existing queue expiry, visitor and critical-need interruption, owner pause, priority, model pacing, and at-most-once claim remain. A failed, unavailable, or unverified action cannot advance the tail. The existing queue can be disabled without changing normal single-action behavior.
- **Only** in an isolated Worker with both `ACTION_SEQUENCES=true` and `INTEGRATED_ACTION_QUEUE=true`. No config/deployment or budget change. Baseline remains the current independent `plan_actions` tool.
- Run offline matched garden fixtures (ordinary decisions vs queued steps), failed pick, wrong/duplicate fruit, expired or interrupted plans, one-step creative actions, stale first targets, and quote boundaries. Compare successful routines, actual model request count and full input size (target ≤6,000), not number of actions alone. Mocked model choices establish execution and failure handling; they do not prove Luna voluntarily queues more often. Obtain separate approval for any bounded paid matched-model trial before rollout.

### Offline results

- Meal fixture: direct choices 3 calls, integrated queue 1, same completed meal. A same-type fruit already in the bag was not consumed in place of the newly picked one.
- Watering fixture: 4 direct calls vs 2 in both the current fast queue and integrated fast queue, same watered plot. The new decision interface does not make the existing executor faster when the old planning tool actually gets selected.
- Fixed-response interruption checks covered empty tree, changed fruit, missing item receipt, new critical need, visitor, disabled experiment, invalid role/target, and a drawing with a prohibited continuation.
- Local o200k estimate (instructions + context + serialized schemas): 3,814→3,614 and 5,228→4,978 in two fixtures. These are not provider measurements or a blanket ceiling guarantee. Full Worker suite: 355 tests plus typecheck. No live state or paid model used.
