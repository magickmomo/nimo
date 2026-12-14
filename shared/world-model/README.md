# Shared world model

These plain TypeScript files are imported by both the Next.js site and the Worker.

| File | Owns |
| --- | --- |
| `world.ts` | State shape, defaults, need changes and display semantics |
| `world-map.ts` | Existing live-map API, bound to the current layout |
| `garden-map-engine.ts` and `map-layout.ts` | Pure layout-driven collision, coordinates, paths and perception |
| `live-garden-layout.ts` | The live garden’s stable object IDs, landmarks and footprints |
| `item-registry.ts` | Static item labels, slot use and the item catalogue |

Keep this code pure: no UI, Worker bindings, database access or side effects on import. The web re-exports these files for existing imports.

## Moving a fixed landmark

Edit the numbered 16×16 board in [`live-garden-layout.ts`](live-garden-layout.ts). Rows go north to south; columns go west to east. Coordinates in the garden are (column, row), starting at 1. For example, the shop token `SH` is at (12, 5). To move it, swap `SH` with an empty `..` tile. Keep the token and its stable ID. The Worker and both renderers read the same placement; no separate coordinate edit is needed for vending, the gallery or Terminal interactions.

- Each landmark token is an **anchor**, not a drawing of the whole model. The bench also occupies the tile immediately north of its anchor. The Oracle occupies a 2×2 starting at its north-west anchor. The shop blocks only its anchor, but its 3D model extends over four more columns to the east and two rows north. Check visual clearance as well as collision.
- Review the proposed layout against a saved world snapshot before deploying. Wildflowers, the discovery marker, Nimo’s position/journey and existing plot coordinates are saved separately. The grid won’t move them. Moving a plot needs a matching data change; don’t overwrite saved crops or place a landmark over an active tile. `ST` sets the shared map fallback, not a persisted position. Database seed and migration files are separate.
- Run Worker and web tests and preview the rendered garden before merging. The parser rejects missing, repeated and unknown tokens, and the engine rejects overlapping or out-of-bounds collision footprints. To try an alternate map without touching production, use a separate `createGardenMap(layout)` with its own state.

Hidden fruit effects and Worker timers live only in `world-worker/src/world/live-garden-rules.ts`. Existing rows and migrations still belong to the live world. A World 005 preview will need its own route, storage and seed data; don't point alternate layouts at the live Worker or put hidden effects into the browser bundle.
