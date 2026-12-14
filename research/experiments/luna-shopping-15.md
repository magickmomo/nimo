# Luna shopping through 15 steps

[Run 49184543633](https://github.com/magickmomo/nimo/actions/runs/49184543633) · [Episode traces](./luna-shopping-15.json)

Six rounds per item (carrot or tomato) and starting balance (zero or three coins) per condition. Independent copies of scripted histories, same goal, tools and model. The shorter variants carry the same shopping facts, with a one-token difference at the start. Grouped puts the price listing, balance, machine, carried produce and outcome history together near the goal. Labels and order also change. No action rule was added.

## Zero coins

| Context | By 6 | By 9 | By 15 | Sold | Steps across 12 attempts |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full | 2 | 4 | 8 | 8 | 138 |
| Shortened | 1 | 3 | 5 | 6 | 147 |
| Grouped | 2 | 11 | 12 | 12 | 91 |

One shortened tomato episode ended with a model error at step 14 and counts as incomplete. Success means verified ownership. The checkpoints use the same trajectories and include queued actions. Grouped completed six of six for each item, averaging 7.58 steps versus a four-step shortest route. Ten revisited the shop and eight made a failed purchase attempt. No grouped zero-coin run took the shortest route.

## Three coins

All 36 bought without selling. Immediate purchases were 2/12 full, 11/12 shortened and 12/12 grouped.

## Interpretation

The earlier [nine-step comparison](https://github.com/magickmomo/nimo/actions/runs/49183432419) had 2/4 zero-coin completions per arm. Here the grouped advantage is already visible by nine steps. Test outside shopping before adopting this format generally. The test cannot separate the effects of grouping, field names, order or use of historical evidence.

399 paid calls, 181357 micro-GBP buffered estimate under a 20p cap, 4335 maximum reported input tokens. 12 offline combinations passed. No production changes.
