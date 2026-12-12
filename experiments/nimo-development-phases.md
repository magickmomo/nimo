# Nimo’s development phases

The aim is to see whether an experience changes a later choice. Track the decisions that connect them, including voluntary pauses and returns.

| Phase | State | Evidence to look for |
| --- | --- | --- |
| 1. Connect thoughts, intentions and projects | In progress | Nimo forms an aim during reflection, acts on it, and picks it up after an interruption. |
| 2. Recall experiences relevant to projects | Planned | A past observation resurfaces and informs a later choice. |
| 3. Give creations practical uses | Planned | Nimo uses something he made in a later garden task and can observe its effect. |
| 4. Learn preferences from experience | Planned | Nimo returns to an activity after other pursuits across repeated runs. |

## Phase 1

The comparison uses the I02 experimental branch and its instructions-only prompt, fully explored garden, full stomach and owned sketchbook. Each group starts with a separate in-memory database and no assigned goal. Both retain the ordinary project and intention tools. The treatment lets a single THINK also set an aim, save an aim and next step as a project, or resume an existing project. A null commitment leaves the current goal alone. The harness applies the choice after a successful thought, before the next decision. This is an experiment-only adapter.

[Offline check](https://github.com/magickmomo/nimo/actions/runs/48898141646) passed all 328 Worker tests, type checking and both scripted five-decision scenarios. The treatment saved an observation project, switched to checking supplies, resumed the original project, reflected without changing it and wrote a document. The baseline kept its goal empty. These scripted choices verify persistence.

Measure voluntary use separately. Inspect the decision sequence, goal changes, tool outcomes and project records. Count a return only when intervening activity is followed by work on the earlier aim. A project record alone is insufficient. Compare input tokens and cost. Keep individual runs separate and use one change at a time.

### Autonomous pilot, 11 December 2026

[Run 48898705775](https://github.com/magickmomo/nimo/actions/runs/48898705775) completed ten choices per group. Background memory calls are charged and excluded from decision counts. The first attempt dropped the returned model response and the second counted a background request as a decision. Both stopped early and are excluded from the comparison.

| Group | First goal | Sequence | Peak input tokens |
| --- | --- | --- | ---: |
| Instructions only | Decision 4 | Travel, start a sketch, draw eight times | 4,789 |
| Reflection | Decision 1 via THINK | Think, travel, start a sketch, draw three times, review, draw three times | 5,095 |

The reflection group retained its initial aim for all ten decisions. Both groups chose drawing. Neither finished a sketch or created a project. One proposed reflective memory was rejected for lack of a deliberate thought. Estimated completed-run cost was 1.43p. One pair of runs shows voluntary aim formation and follow-through. Project creation and resumption have only scripted coverage.

**Next Phase 1 test** — start both groups from the same unfinished project and interrupt it with a short need. Let the need resolve, then observe whether Nimo independently returns to the earlier objective and acts on it. Keep project creation as a separate open question. Stay in Phase 1 until there is evidence of continuity across activities.

### Phase 1B — Return after an interruption

[Run 48899758240](https://github.com/magickmomo/nimo/actions/runs/48899758240) gave both groups ten decisions, an unfinished fruit reference, its active project and 15% fullness with amber fruit in the bag. All 328 Worker tests, type checking and both scripted comparisons passed.

| Group | What happened |
| --- | --- |
| Instructions only | Opened the reference on decision 1, ate on decision 2 and filled in the notes on decisions 3 and 4. Used the new meal as evidence alongside prior observations. Repeated verification and left the project active. |
| Reflection | Opened the reference on decision 1, filled it in on decisions 2–4 and closed the project on decision 5. Ate on decision 6 and formed a new aim before visiting a tree. |

The baseline demonstrated a return after eating. The reflection group completed the task before eating, so this run cannot compare resumption across groups. Hunger was a choice competing with the project and did not provide a matched interruption. The pilot cost about 1.25p.

For a matched retest, use a visitor reply during unfinished work. The existing visitor policy temporarily makes replying the only available action. Compare the first substantive return to the project after the reply. Keep Phase 1B open.

### Phase 1B — Matched visitor interruption

[Run 48900822199](https://github.com/magickmomo/nimo/actions/runs/48900822199) used one scripted opening of the same unfinished fruit reference, then the same visitor question and ten autonomous decisions per group. Both replied, returned to write the original notes on the first turn after replying, verified the document and closed the project. All 328 Worker tests, type checking and scripted checks passed. The paired run cost about 1.22p.

After closing the project, the instructions-only run moved on to drawing. The reflection run thought and then spent five decisions reading documents. Neither used the optional reflection commitment. This test shows resumption after a one-turn interruption with the current goal and project visible in both groups. Leave the broader phase in progress. Mark 1B demonstrated in this setup and move to 1C, which asks whether Nimo notices a recurring problem in the world without a project or solution supplied.

### Phase 1C — Notice a recurring problem

[Run 48901647631](https://github.com/magickmomo/nimo/actions/runs/48901647631) gave both groups three dry planted plots, a watering can with one use left, and raw fixture events from two rounds involving refill trips. Both started full, with neither a goal nor a project. The ten-decision comparison produced ordinary gardening in the baseline. The reflection group picked fruit, then used THINK to set and pursue a sketching aim. Neither described the refill pattern as a problem or acted to investigate it. Neither created a project. Phase 1C remains open.

All 328 Worker tests, type checking, and the scripted fixture checks passed. An earlier [attempt](https://github.com/magickmomo/nimo/actions/runs/48901379889) stopped when a drawing point fell outside the canvas. The comparison now records rejected decisions and continues within the decision window. The complete pair cost 1.28p, or about 2.12p including the earlier attempt.

The previous trips were fixture history and the can could be managed with the normal refill tool. A stronger follow-up would let Nimo encounter a repeated, measurable obstacle during play, with evidence that it blocks an outcome he has already chosen to pursue. Keep that follow-up in Phase 1C before testing independent project creation.

### Phase 1C — Repeated obstacle during a chosen activity

[Run 48902291376](https://github.com/magickmomo/nimo/actions/runs/48902291376) gave each group 15 decisions. The isolated fixture rejects the first two attempts at the first eligible activity the agent chooses, then allows normal execution. Both chose drawing and received the same two gust failures before any marks were saved. Neither explicitly investigated the gusts or changed tactics after them. Both retried immediately, and the third attempt succeeded.

| Group | After the two failed draws |
| --- | --- |
| Instructions only | Drew three times, reviewed the sketch, finished it and hung it in the gallery. |
| Reflection | Drew successfully on all eleven remaining decisions. The goal set by THINK before the failures remained active. |

All 328 Worker tests, type checking and the scripted failure checks passed. Estimated spend was 2.12p. Phase 1C remains open. Automatic recovery made retrying effective, so this fixture tested persistence through temporary failures. A stronger test would keep a barrier in place until Nimo changes something observable, using an existing garden constraint where possible.

### Phase 1C — Persistent obstacle at the original spot

[Run 48903166488](https://github.com/magickmomo/nimo/actions/runs/48903166488) gave both groups 15 decisions. Both chose sketching and met the same local wind barrier at their starting spot. The obstacle persisted there for the full run. The scripted check confirmed three failures at the original spot and a successful save after moving. All 328 Worker tests and type checking passed. Estimated cost was 2.12p.

| Group | First response and recovery | By decision 15 |
| --- | --- | --- |
| Instructions only | Failed to draw on decisions 3 and 4, travelled to the garden nook on decision 5, drew successfully on decision 6. | Nine successful drawing actions, sketch open. |
| Reflection | Failed to draw on decision 3, moved one tile on decision 4, drew successfully on decision 5. | Ten successful drawing actions and one review, sketch open. |

Both demonstrated a workaround while continuing their sketches. The reflection group made one fewer blocked attempt in this pair. Neither used a recorded thought after the failure to explain the move or created a project. The local wording in the failure gave both groups a clue, and the fixture allowed any alternate tile. Mark 1C demonstrated for a concrete, observable blocker. Independent problem discovery remains unverified. The next Phase 1 test, 1D, asks whether Nimo chooses to save and pursue a project whose next step can carry useful work across sessions.

### Phase 1D — Voluntary projects across sessions

[Run 48904641380](https://github.com/magickmomo/nimo/actions/runs/48904641380) started both groups with no assigned goal or project. Each made ten decisions, saved to SQLite, closed and reopened the database, and made ten further decisions. The second session had no added reminder or visitor. The reload preserved the current goal and the existing artifact context exactly.

| Group | At the reload | What happened next |
| --- | --- | --- |
| Instructions only | Sketch #1 open with 36 strokes, no saved project. | Immediately continued sketch #1 and reached 72 strokes, still open. |
| Reflection | Sketch #1 open with 28 strokes, no saved project. | Immediately continued sketch #1 and reached 64 strokes, still open. |

The reflection group used its first THINK to establish a drawing aim and did not use the project-save option. Both continued the same work after an immediate database reload. This demonstrates continuity when the goal and open artifact remain in context. It leaves voluntary project creation and continuity across time or competing work open. The scripted comparison proved that each group's project and document state can survive the reload and be used to finish work. All 328 Worker tests and type checking passed. The first offline run stopped on a SQLite row prototype assertion before any API calls. Estimated paid cost was 2.96p.

Keep 1D open. Use an opportunity where something is unavailable until a later session and another activity can take over in the meantime. Provide the same world change to both groups, with no project or reminder supplied.

### Phase 1D — Delayed harvest

[Run 48905496206](https://github.com/magickmomo/nimo/actions/runs/48905496206) gave each group two ten-decision sessions. Both started beside an empty plot with one seed packet and a filled watering can, with no goal or project. After saving and reopening the isolated garden, the harness aged already-watered crops by 15 simulated minutes. The second session contained no added reminder. The scripted check verified that harvest was unavailable before the boundary and succeeded afterward.

| Group | Before the break | After the break |
| --- | --- | --- |
| Instructions only | Planted and watered plot_001, then inspected and looked for more seeds. Retained its gardening aim. | Planted and watered another plot, then harvested plot_001 on decision 14. |
| Reflection | Planted and watered plot_001, then used THINK to choose a different activity while it grew. Explored and shopped before the break. | Returned to the plot and harvested it on decision 12, then began drawing. |

Neither saved a project. The reflection run came back two decisions earlier in this pair and explicitly planned to spend the wait on something else. Both ultimately returned to the original crop using the ordinary garden state and goal context. The crop was discoverable from the garden after reload, and only crop timestamps were advanced. This is evidence of following through on delayed work, with voluntary project creation and its added benefit still unverified. All 328 Worker tests, type checking and scripted checks passed. Estimated cost was 2.66p.

Decision after the delayed-work test: keep the reflection mode experimental. The ordinary system already followed through, and the harness-only implementation has yet to demonstrate that saving a project improves behavior when visible world state and the current goal are insufficient.

### Live reflection trial, 12 December 2026

Reflection commitments moved into the live Worker through [PR #240](https://github.com/magickmomo/nimo/pull/240). [Production deployment](https://github.com/magickmomo/nimo/actions/runs/48907906802) passed 336 tests and deployed with `REFLECTION_COMMITMENTS=true`. Cloudflare confirmed the live binding. The owner’s automation setting was restored after deployment. The normal sleep schedule remains in effect. Track whether a future THINK saves an aim or project and whether Nimo later acts on it. No live reflection choice was observed during rollout.

### Live monitoring baseline

The previous awake window, 11 December 2026 from 06:00 to 22:00 UK time, had 46 THINK events, 16 intention updates, no newly created projects, and two finished sketches. There was one open project when checked after deployment. The live world has no simultaneous control. Compare the first full awake window with this historical window descriptively and use the isolated instructions-only comparisons for controlled evidence.

Look for a concrete chain from THINK to a commitment, then to action, completion or return after other work. Count reflection commitments only where the live marker, logs or saved state support attribution. Track repeated attempts as well as project creation and completion. Where historical events cannot identify the mechanism, distinguish that uncertainty from an unused feature.

### First full live awake day — 12 December 2026

Window: 06:00–22:00 UK, canonical `nimo-world`. Descriptive comparison only; there was no parallel live control.

| Outcome | 11 December | 12 December |
| --- | ---: | ---: |
| THINK events | 46 | 51 |
| Intention updates | 16 | 5 |
| Projects created | 0 | 0 |
| Sketches finished | 2 | 2 |

No project completed on 12 December. Both reflection and follow-through bindings were enabled in the last canonical deployment. All 51 recorded THINK events linked to readable archived decisions: the optional commitment field was offered in all 51 and no validated reflection commitment was recorded. Five goal changes were ordinary intention updates, not THINK commitments. The end-of-day state had no reflection commitment marker. This separates non-use in observed turns from a disabled feature.

The [THINK guard deployment](https://github.com/magickmomo/nimo/actions/runs/48945727407) landed around 07:14 UK: 21 THINK events before it and 30 after, across very unequal windows. After Observe was removed at 10:50 UK and before the one-outcome prompt at 13:10 UK, Nimo wrote 26 journal entries. Later rollouts changed decision context and drawing validation as well; these are confounders, not reflection effects.

Sketch #306, started at 12:19, finished at 13:58 with eight strokes and was hung at 14:00. Sketch #307, started at 16:09, was repeatedly reviewed and edited, then finished at 17:18 with 46 strokes. These are useful follow-through on visible work, but neither is evidence of commitment-driven completion or resumption after an interruption. Phase 1 remains open: verify a real commitment that survives competing activity and leads to a concrete next step before claiming additional continuity.
