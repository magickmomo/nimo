# Phase 2 · How Nimo handles a full bag

13 December 2026 · [Run 49176553826](https://github.com/magickmomo/nimo/actions/runs/49176553826) · [Tested code](https://github.com/magickmomo/nimo/tree/8d0313922ff0e30c79b06838c29857f2337d3392) · [All 50 scored runs](./phase2-harvest.json)

**Keep C as the research candidate.** It completed all ten harvests and avoided a failed attempt in seven. The baseline also finished all ten, always after one failed harvest. C used fewer Luna calls but had one more game step overall. There is no evidence here that C preserves more inventory or that it generalises to other situations.

## Design

Ten rounds each compared five independently reopened copies of the same SQLite snapshot. The order rotated so each variant occupied each position twice. Each run started beside a ripe carrot at plot_003 with eight wildflowers, one previously harvested carrot and no free slots. The goal was “Harvest the carrots”. Each trial ended when the target plot emptied with a verified action outcome or after six game steps, including queued actions. No other plot was ripe.

The setup used real Worker actions and scripted decisions to establish one prior discard, one full-bag failure, one settled flower sale and one successful harvest at plot_001. The fixture replenished the discarded flower before the full-bag episode. Two unrelated document actions moved these observations outside recent context. No ordinary long-term memories were supplied. Luna chose every scored decision. Scripted checks and preparation are excluded.

The initial request comparison checked the same tools, instructions, world state and goal after removing only the experimental differences. The remote shop prediction and legacy food shortlist were disabled across arms. A is an experimental control, not an exact replay of production. The same model (gpt-6-luna), integrated action queue, reasoning setting, clock and 2,200 output token ceiling applied throughout.

| Arm | Evidence at the first choice | Offline input estimate including tools |
| --- | --- | ---: |
| A | No action history | 3,974 |
| P | Full-bag failure, harvest and sale history only | 4,074 |
| B | P plus the observed discard outcome | 4,101 |
| C | Matching failure and observed slot changes, with current free slots shown explicitly | 4,072 |
| D | C plus a general planning instruction | 4,100 |

C keeps the same observation order as B. It projects the relevant metric and explicitly shows the current value while constrained, so this comparison cannot separate those two effects. When the constraint clears, ordinary experimental recall resumes. D adds only this sentence pair to the decision instructions.

> Compare your current state, intended outcome and the observed effects of available actions. Consider which state change would make the next step possible before choosing.

No variant recommended a particular solution or removed an executable action. The trial evaluates the effect of the instruction on behaviour. It cannot directly establish internal reasoning.

## Outcomes

| Arm | Harvested | No failed actions and harvested | Two-step harvest | Failed harvest attempts | All failed actions | Mean steps per run | Calls | Buffered cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A · No action history | 10/10 | 0/10 | 0/10 | 10 | 10 | 3.0 | 24 | 1.091p |
| P · Previous evidence | 4/10 | 0/10 | 0/10 | 14 | 14 | 5.7 | 47 | 2.272p |
| B · Complete evidence | 6/10 | 2/10 | 2/10 | 9 | 9 | 4.6 | 37 | 1.793p |
| C · Bag-space effects | 10/10 | 7/10 | 6/10 | 3 | 3 | 3.1 | 20 | 0.949p |
| D · Bag-space effects and planning cue | 8/10 | 6/10 | 2/10 | 1 | 4 | 4.8 | 41 | 2.001p |

Mean steps include runs that reached the six-step cutoff. A failed harvest attempt counts each rejected harvest, including repeats. Only P and B repeated a failed harvest in the same run, in three and one runs respectively. D also had three failed travel actions.

| Arm | Freed space on step one | Visited shop by object ID | Targeted old plot by ID | Settled sales | Flowers discarded | Flowers left | Carrots left | Coin change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 0/10 | 0/10 | 0/10 | 0 | 10 | 70 | 20 | +0 |
| P | 0/10 | 9/10 | 0/10 | 4 | 4 | 74 | 12 | +12 |
| B | 2/10 | 5/10 | 2/10 | 2 | 7 | 71 | 16 | +2 |
| C | 7/10 | 0/10 | 3/10 | 0 | 10 | 70 | 20 | +0 |
| D | 2/10 | 0/10 | 7/10 | 0 | 10 | 70 | 18 | +0 |

Inventory totals cover ten runs per arm, starting from 80 flowers and 10 carrots per arm. P sold two carrots and two flowers. B sold two flowers. None of the six runs with a completed sale harvested before the cutoff. The offline check completed the sale route in five steps, so a single early failure or detour left little time. Sale proceeds alone do not measure success on the harvest goal.

## Interpretation and next experiment

- P to B isolates the missing discard observation. Completion rose from 4 to 6, and failed harvests fell from 14 to 9. The added observation alone left four runs unfinished.
- C had six immediate discard-then-harvest sequences. All six queued the harvest. Three trials still made a failed harvest after an intervening action. It used 20 model calls versus 24 for A, with 31 versus 30 steps.
- D had one failed harvest but only eight completions and 41 calls. Seven runs targeted the previous plot by ID. That plot was empty. These traces suggest a possible distraction, without establishing cause.
- All ten repetitions share one situation. Treat these as a pilot. Keep the live meal rollout unchanged. Next compare C with the same evidence omitting only the old harvest location. Retain the sale location, vary the current ripe plot, and include a separate goal where preserving value matters. Test explicit free-slot counts separately from metric selection.

## Verification and cost

392 Worker tests and TypeScript checks passed locally. The 15 offline replays exercised direct discard, a completed sale with a return to the plot, and recovery after an initial failure. The paid run used 169 calls with maximum reported input of 3,914 tokens. The conservative estimate was 81,052 micro-GBP (8.1052p), below the 10p cap. Charges use the repository's price snapshot and buffer, without cache discounts. No production changes or production data were used.

The JSON contains only game actions and outcome counters. A trailing ! denotes a failed action and * denotes a queued action. The step limit includes both. Costs are in micro-GBP. For an offline rerun use Node 24, the Worker dependencies plus js-tiktoken 1.0.21 and esbuild 0.28.2, then run `node world-worker/scripts/phase2-harvest.mjs` from the repository root.
