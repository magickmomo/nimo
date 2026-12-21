import type {ItemKind} from "../../../shared/world-model/item-registry";
import {allotmentGrowthMs} from "../../../shared/world-model/allotment-crops";

// Server only: the agent learns hidden effects from verified outcomes, not map data.
export type Fruit = "amber" | "blue" | "red";

export const LIVE_GARDEN_RULES = {
  cropGrowthMs: allotmentGrowthMs("turnip"),
  inventoryCapacity: 9,
  hungerPointsPerSecond: 1 / 60,
  // Register additional carried foods here. Negative hunger changes increase fullness.
  consumables: { crop: -12, carrot: -25, tomato: -40 } as Partial<Record<Exclude<ItemKind,Fruit>,number>>,
  fruit: {
    hungerDelta: { amber: -35, blue: 0, red: 18 },
    trees: { tree_001: "amber", tree_002: "blue", tree_003: "red", tree_004: "amber", tree_005: "blue" },
    regrowth: { seed: 48162, minSeconds: 75, spreadSeconds: 46 },
  },
} as const;
