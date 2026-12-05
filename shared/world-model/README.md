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

The current production map is defined in `live-garden-layout.ts`. `world-map.ts` binds it to the engine and keeps the existing API for the Worker and web. To test another garden without touching production, construct a separate `createGardenMap(layout)` instance with its own size, starting point and object footprints.

Hidden fruit effects and Worker timers live only in `world-worker/src/world/live-garden-rules.ts`. Existing rows and migrations still belong to the live world. A World 005 preview will need its own route, storage and seed data; don't point alternate layouts at the live Worker or put hidden effects into the browser bundle.
