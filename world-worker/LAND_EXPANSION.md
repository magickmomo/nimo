# First adjacent garden parcel (staged)

The existing `expand_world` remains a proposal for creator review. `acquire_land(direction)` is an optional real economy transaction, available only with `LAND_EXPANSION_ENABLED=true`, an unexpanded garden and at least 50 coins. No bag slots or additional model calls are required. The existing 16×16 garden and fixed landmark coordinates stay unchanged. One parcel is available in this first release: east or south (not both). Avoid negative coordinates until a broader origin/coordinate migration is designed.

The 16×16 parcel doubles owned space to 512 tiles; grass terrain, stable rocks/shrubs, two existing-system soil plots and one naturally flowering patch persist. Rocks and shrubs are inspectable, not a new harvest mechanic. Wildflower capacity increases from 12 to 24. The renderer retains the original scene when Nimo is in the original garden and offers an overview; outside it uses the same authoritative state in a 2D map. A continuous expanded 3D scene, terrain variation/editing, north/west expansion and subsequent parcel purchases are deliberately deferred.

The existing navigation engine receives an owned-tile predicate. Journeys, sightings, inspection, notes, seeds, planting, watering, harvesting and wildflower editing use existing mechanisms. An unowned tile cannot be visited or planted. A purchase writes the existing garden transaction ledger, debits the existing vending balance, saves ownership and objects, materialises existing garden rows and records a verified LAND_ACQUIRED event in one D1 batch. Duplicate, unaffordable and subsequent purchases roll back. The planner sees the land only as an optional opportunity, and completion proof matches committed ownership.

## Review and testing

- `npm test --prefix world-worker` and `npm run typecheck --prefix world-worker`
- `npm test --prefix web` and `npm run typecheck --prefix web`
- `node --test world-worker/tests/land-expansion*.test.mjs` runs migration preservation, east/south purchase, rejected purchases, crossing boundaries, existing gardening, return travel and the matched snapshot fixture replays.
- The replays use the production harness with a known local fixture, equal actor settings, deterministic scripted choices, and no paid calls. Control, feature-enabled decline and feature-enabled acquisition are separated. No claim about voluntary live model behaviour follows from a scripted replay. The fuller comparison uses two existing projects and twelve patches. Representative serialized request sizes: 21,718 → 22,211 bytes (+2.3%); fuller 22,692 → 23,185 (+2.2%). These are bytes, not measured model input tokens; a rough four-bytes-per-token estimate is below 6,000 but actual token usage must be checked before merge. No prompt cache or budget settings have been changed.

## Release gate (not authorised yet)

Leave flag false and do not merge or deploy without approval. Before any production release, pause Nimo, take a verified D1 backup, check current main for conflicts, inspect constraints and existing revision hooks, apply migration 104 once to the canonical DB, verify old rows and triggers, then deploy with flag false. Only enable under separate approval after a matched production-snapshot model replay with a specified spending cap, preserving the original state and setting. Disabling the acquisition flag does not remove acquired land or prevent travelling home. Do not run the main deployment workflow or migrate remote D1 for this branch.
