# Trowel and persistent garden editing

Feature switch: `WORLD_EDITING_ENABLED=true`. It is deliberately disabled in the production configuration until a separately approved replay and rollout. Migration 103 widens the existing nine-slot inventory table without resetting the world. The deployment workflow checks the inventory schema before applying it. No new storage service, binding, scheduler or model call is introduced.

- Store: a reusable garden trowel costs five garden coins, takes one slot, and is not sold by the vending machine. It cannot be bought twice; existing bag and coin checks are atomic. It is a permanent, unsaleable tool, like the watering can.
- Edits: with a trowel, stand on or one cardinal tile from a patch (including one with zero blooms). `edit_wildflower_patch` selects the patch ID and a destination: north/east/south/west relative to Nimo, or `clear`. A move is restricted to unoccupied walkable grass in reach of Nimo, not distant teleportation. Move leaves the patch row, bloom count, planting time and regrowth deadline unchanged. Clear removes it and frees one patch slot, without yielding an item.
- Plant: the existing gathered-seed action still works, including without a trowel. It consumes one seed and respects the 12-patch cap. A new patch gets its own identity even at a previously used location. Both planting and editing reject plots, reserved marker tiles, existing flowers, fixed obstacles and edges.
- Verification: a patch edit commits its structured transaction history and public result event in the same database batch. The next perception contains actual coordinates, and the patch ID is preserved in episodic evidence. The existing live snapshot and garden/minimap renderer read the changed coordinates directly. The shop card and inventory show the new tool.
- Autonomy: editing is optional, no preferred layout or scheduled landscaping objective is supplied, and rearranging carries no special novelty reward. The existing planner can use verified move/clear/plant events as milestones. Repetitive edits are measured, not prohibited by an arbitrary cooldown.

Before enabling: run the matched 12-patch comparison described in [production-replay.md](../scripts/production-replay.md), inspect independently chosen goals and edits, and verify ordinary care and token usage. The scripted fixture tests only establish mechanics.

## Offline prompt sizing

Representative 12-patch fixtures, current production prompts and tool schemas, no paid calls. Estimated with `o200k_base` over the full serialized request (including schemas and wrappers; this is not provider-reported usage):

| Scenario | Actor off | Actor enabled | Planner off | Planner enabled |
| --- | ---: | ---: | ---: | ---: |
| Shop | 5,384 | 5,405 | 3,980 | 3,827 |
| Fuller patch area (three projects, recalled memories, six bag items) | 6,212 | 5,970 | 5,131 | 4,981 |

The enabled fuller actor reduces duplicate context and shortens displayed memory/project prose, retains verified evidence IDs, item kinds and water units, and preserves live target enums. No underlying memory or project is changed. Check actual input-token usage in the real matched replay before enabling.
