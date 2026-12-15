# Goal formation on a production snapshot

[Run 49567947382](https://github.com/magickmomo/nimo/actions/runs/49567947382) used four isolated copies captured at 14:50:51 UTC on 15 December 2026. No initial goal or queue. Each arm ran 50 Luna decisions with a 5p limit. All completed, with a combined estimated charge of 12.3766p. See [redacted summaries and action sequences](formation-281.json) and [interventions](https://github.com/magickmomo/nimo/blob/85e42e7f00d547f8862232fea53ece746e9215dd/world-worker/scripts/goal-formation.mjs).

| Arm | Started | Closed with evidence | Model errors | Accepted action types | Meals at ≥80% / meals | Cost in pence |
|---|---:|---:|---:|---:|---:|---:|
| optional | 0 | 0 | 2 | 6 | 12/13 | 3.2718 |
| control | 0 | 0 | 5 | 11 | 3/8 | 3.2161 |
| reflective | 2 | 1 | 1 | 8 | 6/7 | 3.3696 |
| required | 1 | 0 | 27 | 5 | 0/0 | 2.5191 |

The control queued an Oracle question and saved a simulated code draft without an explicit goal. Optional formation produced four document writes and no goal. Required formation constrained the first choice to setting a goal. The goal stayed open. Reflective formation closed a goal from decision 19 on decision 21 citing eat_fruit. The second goal from decision 31 remained open through a run of 19 marker inspections.

A cycle requires a finite goal and a closure citing a successful event from the same goal. The test cannot establish whether that event semantically fulfilled the criteria. The model error column counts model_error turns including validation errors. An exclamation mark on an action in the data indicates execution failure, which is separate. Queued steps can increase step counts above 50.

This exploratory comparison used one trajectory per arm. It reproduced missing explicit goals in the control, but the control did initiate coding and research. No intervention established a reliable improvement. The replay omitted background Oracle responses, future visitors and independent memory consolidation. Rapid calls can change cache behaviour. Raw goals, criteria and failure messages were omitted from reports.

A follow-up should distinguish action receipts from evidence for factual memories. DISCOVERY_MARKER_INSPECTED and TERMINAL_DRAFT_SAVED are logged but excluded by eligibleEvent, which also controls goal citations. A queued question only proves submission. Check goal-specific receipts, rejection codes and repeated targets before attributing the loop to a specific cause.
