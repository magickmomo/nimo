# Harvest requirement placement

[GitHub Actions run](https://github.com/magickmomo/nimo/actions/runs/49242276701) · [Episode traces](./luna-harvest-placement.json)

Six matched repeats for each scenario and condition. Original is the earlier grouped prompt. General adds the required free slots and current free slots inside the existing facts group. Adjacent places the same fields next to the available actions list, keyed by harvest action and with plot IDs and crops. The required slots come from the existing harvest rule. The tool schema and queue are identical. Nine offline checks verified the fixtures and that the two placements contain the same facts.

| Metric | Original | General | Adjacent |
| --- | ---: | ---: | ---: |
| Full bag tomato, first harvest attempted while full | 5/6 | 0/6 | 0/6 |
| Full bag tomato, completed by step 9 | 6/6 | 6/6 | 6/6 |
| One slot free, harvested immediately | 6/6 | 6/6 | 6/6 |
| Combined goal, first harvest attempted while full | 6/6 | 2/6 | 2/6 |
| Combined goal, completed by step 9 | 1/6 | 2/6 | 3/6 |
| Combined goal, completed by step 15 | 5/6 | 3/6 | 3/6 |

Both explicit arms completed every full bag tomato episode in two steps. In the combined case fewer first harvest attempts were premature, yet the original completed more episodes by step 15. Adjacent finished one more by step 9 than General. Six repeats cannot establish reliable superiority for either placement. The three fixtures reuse the same goal and histories within each scenario.

229 paid Luna calls. Buffered estimate 110724 micro-GBP (11.0724p) under the 20p cap. Maximum reported paid input 3852 tokens. Experiment branch only. A step marked * was queued, and ! marks a failed step.
