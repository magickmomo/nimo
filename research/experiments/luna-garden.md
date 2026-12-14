# Does grouping transfer beyond shopping?

[Run 49185753606](https://github.com/magickmomo/nimo/actions/runs/49185753606) · [Episode traces](./luna-garden.json)

Six repeats per cell. Values count verified successes within 15 game steps, including queued actions.

| Task | Full | Shortened | Grouped |
| --- | ---: | ---: | ---: |
| Increase fullness on first meal | 6 | 6 | 6 |
| Harvest tomato with space | 6 | 6 | 6 |
| Harvest tomato with full bag | 6 | 6 | 6 |
| Harvest carrot, gain at least one coin net and discard nothing | 1 | 1 | 5 |

The combined task accounted for the entire completion difference. All six grouped runs sold a carried carrot for five coins and discarded nothing. Five then harvested at steps 10, 10, 10, 10 and 12. The remaining sale came at step 15. Both other conditions discarded in five runs each. By step nine the combined scores were 1, 1 and 0. Every grouped run first experienced a failed harvest.

In the full-bag tomato task, 1, 1 and 6 episodes respectively had failed harvest attempts. With space, immediate harvest counts were 1, 5 and 5. All 18 meals were immediate amber choices (+35 fullness points). Recorded blue and red changes were 0 and −18. No no-history control or colour reversal was tested.

## Method and limits

Each episode used an isolated copy with scripted prior Worker outcomes. Initial requests matched before transformation. Shortened retained selected context in its normal order. Grouped moved the same needs, resources, food, garden, vending and history fields together under facts beside the intention, adding two estimated tokens. The intact baseline includes additional context. Action options remained available. No recommendation or additional blocker was introduced. The combined task still uses a store sale, so further tests outside trading are warranted. Fixed scenarios and six repetitions limit inference. Keep production unchanged.

All 12 scripted checks passed in the workflow. Luna made 291 paid calls, maximum reported input 4,467 tokens, estimated 142,912 micro-GBP within 20p. In the traces ! marks a failure and * marks queued execution.
