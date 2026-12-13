# Phase 2 transfer test

13 December 2026 · [Run 49177997879](https://github.com/magickmomo/nimo/actions/runs/49177997879) · [Tested code](https://github.com/magickmomo/nimo/tree/5ea3158284e0cbec6dd625471f48cdfcbe7f26ea) · [Episode data](./phase2-transfer.json) · [Previous pilot](./phase2-harvest.md)

**The improvement transferred to the second simple harvest. It did not transfer reliably to the two longer goals.** Each cell gives completed episodes out of three. Numbers in parentheses count episodes with at least one failed harvest.

| Information added | Tomato | Purchase | Combined goal |
| --- | --- | --- | --- |
| Control | 3 (3) | 1 | 1 (3) |
| State | 3 (3) | 0 | 0 (3) |
| History | 2 (1) | 0 | 0 (3) |
| Both | 3 (0) | 0 | 1 (3) |
| No old plot | 3 (0) | — | 2 (2) |

- All three Both tomato runs avoided a failed harvest, although one first attempted an invalid move. No old plot completed each in two steps. State alone always tried to harvest with a full bag. History alone visited the old plot in two episodes.
- In all three Both purchase runs Nimo travelled from vending to shop and back twice without selling. An offline replay of the scripted route confirmed that at the shop the request still contains zero coins, the failed purchase and the previous carrot sale for +5 coins. This rules out disappearance of that fact on the scripted route. It cannot establish why Luna turned back.
- In the combined task 14 of 15 episodes attempted a harvest with a full bag. Both matched the control on completion. The two successes without the old plot came from selling a carrot and selling a flower respectively. Three repeats per condition cannot establish a reliable location effect.

**Next test** Keep the same actions and goals. Compare current retrieval with showing every measured effect of each retrieved event. Separately vary whether the original goal and remaining unmet quantities stay visible after travelling. Record the first action at the shop, sale, return and goal completion. Use a longer secondary cutoff alongside six steps. Leave production unchanged.

The run completed 42 episodes and 183 Luna calls. The maximum reported input was 4,221 tokens. The buffered estimate was 92,155 micro-GBP (9.2155p of 10p, before cache discounts).

## Method

Luna played up to six game steps per episode, including queued actions. Each condition started from its own copy of the same SQLite snapshot for that task. The three rounds rotated task and condition order. All initial requests matched after removing the two experimental fields. No advice, warning or new action restriction was added. The control retains the ordinary world state and action menu. It is an experimental control, not an exact production replay.

- **Tomato** starts at ripe plot 002 with eight blue fruit and a tomato filling the bag. Score a verified harvest at 002. The earlier carrot pilot used wildflowers and plot 003. The new history includes a tomato harvest on 001, so this tests a new situation with relevant experience, not inference about a never-seen crop.
- **Purchase** starts at the vending machine with zero coins, a carrot and the goal of buying a sketchbook. Score actual ownership. Prior observations include a failed purchase and a carrot sale for five coins.
- **Combined goal** uses the original carrot and wildflower setup. Require a verified harvest at 003, a net gain of at least one coin and zero successful discards. Selling and returning takes five steps in the offline solution.

Scripted Worker actions established the history, including a full-bag failure, discard, sale and harvest in the garden tasks. The setup replenished items and reset the purchase balance to recreate the constraint. Two unrelated document actions displaced recent tool results. No long-term memories were provided. These trials test the use of supplied experience. They do not measure spontaneous discovery or retention over days.

**State** adds an explicit current count. **History** adds matching failure and measured changes. **Both** combines these (previous C). **No old plot** removes the previous plot reference from Both while keeping the shop location. This last comparison applies only to gardening. When constraints change, retrieval follows the experimental Worker logic. The focus rules already know about full bags and vending prices. In particular the free-slot history shows slots gained through selling but omits coins gained while the bag is full.

## Checks

All 392 Worker tests and the workflow typecheck passed. Scripted solutions passed all 14 offline combinations. An earlier offline fixture showed plot 004 as a valid harvest option but the decision parser in `world-worker/src/decision-schema.ts` accepts only plots 001–003. We used 002 before starting any paid calls. Resolve that discrepancy separately.

For offline reproduction use Node 24, Worker dependencies, js-tiktoken 1.0.21 and esbuild 0.28.2, then run `node world-worker/scripts/phase2-transfer.mjs` from the repo root. In the JSON, ! marks failure, * marks a queued step and costs use micro-GBP. Each row records one episode. The sold field counts transactions, not units.
