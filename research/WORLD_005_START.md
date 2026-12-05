# World 005: isolated garden preview

**Visitor outcome:** Come back later and find something Nimo chose to create, not a scripted sequence.

## First playable loop

Reuse the current sprites and turnip loop. Start with a small patch of land, a well, a shop, starter seed, two candidate sapling locations and one neighbouring locked square. Nimo chooses where to plant and whether to save his coins for land. Keep startup seed recovery available if he has no seed, standing crop, or money for a packet. Reuse the existing prices for crops; set sapling and plot prices during the playtest.

## Build and verify in this order

1. **Separate preview and save.** Keep `/world` and the existing `/world/lab/005` untouched. Use a distinct preview route, Worker binding/database, seed data and archive namespace. No automatic runs by default; start with local scripted or capped manual turns.
2. **Define the starter layout.** Instantiate `createGardenMap` from `shared/world-model/garden-map-engine.ts` with a separate layout. Connect the preview's turn, navigation, action validation and renderer to that instance. The current live facade and current Worker bindings deliberately still target the original garden. Keep hidden outcomes in server-side rules.
3. **Make player choices persist.** Keep the crop transactions; add sapling placement/growth and an atomic idempotent coin-for-land transaction. Verify the chosen sapling and newly walkable land survive reload and a failed or retried unlock cannot double-charge.
4. **Prove isolation.** Run without production secrets, verify no live reads/writes, then measure per-turn reads before enabling any repeat schedule. Separate databases on the same D1 account do not provide a separate daily free read quota.

The refactor does not create a new world, start a cron, or copy existing memories into it. Test a fresh save first; decide which lessons, if any, should carry forward separately.
