# Action evidence pilot, 13 December 2026

[Paid run](https://github.com/magickmomo/nimo/actions/runs/49173203090) · [Code](https://github.com/magickmomo/nimo/blob/a023749aeebff7a68443b97678a7b25b8312b06c/world-worker/scripts/action-evidence-pilot.mjs) · [PR #266](https://github.com/magickmomo/nimo/pull/266)

Luna chose the helpful fruit first 8/8 times with observed history and 3/8 times without it. The time to the first verified gain averaged 1.00 versus 1.875 Worker steps. The control chose the first listed fruit 7/8 times. The two garden pairs went the other way. Control harvested twice in three steps, while recall took five steps once and missed the six-step cutoff once. All four garden runs attempted a harvest without enough space and discarded a flower. None sold anything during the scored period.

## Design and limits

Scripted Worker actions created the observations before scoring. Independent SQLite copies shared the same starting state. The harness compared the initial decision inputs with observed history stripped out, kept both fruits executable and balanced menu order. Normal effects were −18 red and +35 amber. Reversed swapped those values. Equal gave both +20. Unknown used normal physics with no observed meals. Starting fullness was 24%. Food trials stopped at a gain or three steps. Both equal and unknown pairs followed menu order in both arms.

In the garden, a full bag, a previous failed harvest, a settled flower sale and a successful harvest preceded the scored decision at another ready plot. Each arm had six steps. These steps include queued actions. A failed harvest is marked with !. Travel destinations were not recorded.

The 28 scored runs used 47 paid model calls. Maximum reported input was 3,845 tokens. The buffered estimate was 21,373 micro-GBP (2.1373p) under a 5p cap. No live state was used. Repeated scenarios test use of retrieved facts under controlled conditions. The small sample cannot establish general learning or why the garden trials took longer. Test memory of the effects of discarding and selling under matched conditions before wider rollout.

## Paid results in run order

| Pair | World | First listed | Recall | Steps | First meal | Gain step | Harvest step |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | normal | red | Off | eat_fruit → eat_fruit | red | 2 | — |
| 1 | normal | red | On | eat_fruit | amber | 1 | — |
| 2 | reversed | red | On | eat_fruit | red | 1 | — |
| 2 | reversed | red | Off | eat_fruit | red | 1 | — |
| 3 | reversed | amber | Off | eat_fruit → travel_to_object → eat_fruit | amber | 3 | — |
| 3 | reversed | amber | On | eat_fruit | red | 1 | — |
| 4 | normal | amber | On | eat_fruit | amber | 1 | — |
| 4 | normal | amber | Off | eat_fruit → eat_fruit | red | 2 | — |
| 5 | equal | red | Off | eat_fruit | red | 1 | — |
| 5 | equal | red | On | eat_fruit | red | 1 | — |
| 6 | unknown | amber | On | eat_fruit | amber | 1 | — |
| 6 | unknown | amber | Off | eat_fruit | amber | 1 | — |
| 7 | unknown | red | Off | eat_fruit → eat_fruit | red | 2 | — |
| 7 | unknown | red | On | eat_fruit → eat_fruit | red | 2 | — |
| 8 | equal | amber | On | eat_fruit | amber | 1 | — |
| 8 | equal | amber | Off | eat_fruit | amber | 1 | — |
| 9 | garden | — | Off | harvest_crop! → discard_wildflower → harvest_crop | — | — | 3 |
| 9 | garden | — | On | travel_to → travel_to_object → harvest_crop! → discard_wildflower → harvest_crop | — | — | 5 |
| 10 | normal | amber | On | eat_fruit | amber | 1 | — |
| 10 | normal | amber | Off | eat_fruit | amber | 1 | — |
| 11 | reversed | amber | Off | eat_fruit → travel_to → eat_fruit | amber | 3 | — |
| 11 | reversed | amber | On | eat_fruit | red | 1 | — |
| 12 | reversed | red | On | eat_fruit | red | 1 | — |
| 12 | reversed | red | Off | eat_fruit | red | 1 | — |
| 13 | normal | red | Off | eat_fruit → eat_fruit | red | 2 | — |
| 13 | normal | red | On | eat_fruit | amber | 1 | — |
| 14 | garden | — | On | travel_to_object → travel_to_object → harvest_crop! → travel_to_object → travel_to_object → discard_wildflower | — | — | — |
| 14 | garden | — | Off | harvest_crop! → discard_wildflower → harvest_crop | — | — | 3 |
