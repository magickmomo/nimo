# Shared world model

These plain TypeScript files are imported by both the Next.js site and the Worker.

| File | Owns |
| --- | --- |
| `world.ts` | State shape, defaults, need changes and display semantics |
| `world-map.ts` | Current garden layout, coordinates, collision, paths and perception |
| `item-registry.ts` | Static item labels, slot use and the item catalogue |

Keep this code pure: no UI, Worker bindings, database access or side effects on import. The web re-exports these files for existing imports. This phase does not change the fixed layout or define new world variants.
