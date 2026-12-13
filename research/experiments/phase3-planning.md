# Phase 3 · Can Nimo carry a goal through a shopping trip?

[Run 49179304787](https://github.com/magickmomo/nimo/actions/runs/49179304787) · [Code](https://github.com/magickmomo/nimo/tree/de83bf8f60d9d3835d4f00dc04b697b5dc733802) · [64 episode traces](./phase3-planning.json)

**Keep this experimental.** Showing the original intention is promising, particularly on the carrot purchase. Giving every measured effect alone did not improve overall nine-step completion. Four trials per task per arm leave substantial uncertainty.

| Condition | By step 6 | By step 9 | Tomato harvest | Combined goal | Carrot shopping | Tomato shopping |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | 4/16 | 9/16 | 4/4 | 2/4 | 1/4 | 2/4 |
| Complete | 6/16 | 9/16 | 4/4 | 1/4 | 3/4 | 1/4 |
| Original goal | 9/16 | 11/16 | 4/4 | 1/4 | 4/4 | 2/4 |
| Both | 8/16 | 11/16 | 4/4 | 3/4 | 2/4 | 2/4 |

Task columns show nine-step results. The extra three steps captured 13 more successes, including ten purchases. All 16 simple harvests succeeded by step six. Nine of 16 combined tasks still ended unfinished.

## What happened at the shop

Across 32 purchase trials, Nimo immediately returned to the machine 26 times after first reaching the shop. Five first visits led straight to a sale attempt and one to another move. Of the 31 fresh model decisions immediately after first arrival, all had a remembered sale price and 27 still had the exact original intention. One sale was queued.

In all eight baseline shopping trials, both facts were present yet Nimo immediately headed back. An offline reconstruction with the goal unchanged confirmed that the action list and tool schema offered the carried produce for sale. The carrot replay also showed the three-coin sketchbook price and zero balance at the shop. At that point resource focus had cleared, so even the baseline displayed all recorded sale effects. This limits how much the complete-effects treatment differs at the critical decision. The traces show behaviour, not the model's reason for choosing it.

Original goal alone produced eight eventual sales and six purchases out of eight, compared with four sales and three purchases for baseline. The purchase gain came entirely from the carrot case. The same comparison on the new tomato case was two purchases each.

**Next test** Start directly at the shop and compare the existing context with the same goal, observed price, balance and prior sale effect grouped together. Keep the tool menu unchanged. Score the first action, then verified purchase. Repeat with sufficient coins and different items so automatic selling cannot pass. No live change is justified yet.

The 361 calls used at most 4,092 reported input tokens. Estimated cost was 18.3019p within the 20p limit.

## Design

This is a 2×2 comparison against the [Phase 2 resource experiment](./phase2-transfer.md), not a production A/B test. The baseline already has a revisable intention, progress tracking, a current resource count and measured history focused on the constraint. All arms use identical initial tools, goals and world state within each task. No new action rules, advice or model-generated plans were added.

- **Complete** keeps the same selected evidence and order but displays all recorded metrics and the most recent transition together when focus applies. For example, a flower sale freed one slot, earned one coin and removed one item. The baseline already sees the sale price in the shopping tasks. Evidence is aggregated by action and target, so repeated events may display averages and ranges.
- **Original goal** adds the episode's starting intention to every model request, even when the ordinary intention changes. It does not override a choice or goal revision. The harness supplies this field from the fixture. It tests visibility during a finite task, not long-term storage or automatic goal selection.
- **Both** adds both changes. The baseline adds neither.

Each run used a fresh SQLite copy, a fixed simulated clock and the same integrated queue. Scenarios and arms rotated across four planned rounds. A queued step counts towards the limit even when it uses no model call. The six-step measure is the trajectory truncated at the previous cutoff, not a second trial. Success requires actual state changes.

1. Harvest a ripe tomato at plot 002 with a full bag.
2. Harvest the carrot at plot 003, gain at least one coin net and discard nothing.
3. Buy a sketchbook starting at the machine with zero coins and a carrot.
4. Repeat shopping with a tomato. This new case includes prior experience selling a tomato. It tests transfer to another item with measured evidence, not figuring out an unknown price.

The preparation used scripted Worker actions, including prior failures and sales, then unrelated document activity. Luna controlled the scored episodes. Small samples from fixed situations can identify patterns to investigate, not establish general learning.

## Offline verification

392 Worker tests and TypeScript checks passed. All 16 scripted combinations succeeded. The scripted shopping route deliberately changed the current goal to “Visit the shop” during travel and verified that the original goal remained in the two assigned arms. Initial requests matched after removing only the experimental fields. These estimates include tools.

| Initial input tokens | Baseline | Complete | Original goal | Both |
| --- | ---: | ---: | ---: | ---: |
| Tomato harvest | 4499 | 4537 | 4507 | 4545 |
| Combined goal | 4251 | 4289 | 4270 | 4308 |
| Carrot shopping | 4085 | 4103 | 4094 | 4112 |
| Tomato shopping | 4086 | 4104 | 4095 | 4113 |

To reproduce offline, use Node 24, Worker dependencies, esbuild 0.28.2 and js-tiktoken 1.0.21. Run `node world-worker/scripts/phase3-planning.mjs` from the repo root. The JSON marks queued steps with * and failures with !. Decision flags describe the actual request and exclude queued steps. Original intention comparisons use exact text and can count a rewording as a change. Costs are buffered estimates in micro-GBP without cache discounts.
