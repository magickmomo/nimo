import {measuredMealFacts} from "./measured-meal-recall";
import { offeredMeals, type ActionMenu } from "../action-menu";
import { isItemKind, itemDefinition } from "../../../shared/world-model/item-registry";
import type { GardenState } from "../garden";
import { key, readEvidence, type Evidence, type Effect } from "./action-evidence";

type Option = { action: string; target: string; conditions?: string[] };
type Query = {
  options: Option[];
  unifiedMeals?: boolean;
  carried?: string[];
  locations?: string[];
  needs: readonly string[];
  goal?: string | null;
};
const isFruit = (target: string) => isItemKind(target) && itemDefinition(target).source === "world_food_inventory";

type Context = {
  menu: ActionMenu;
  mealsOnly?: boolean;
  garden: GardenState;
  needs: readonly string[];
  goal?: string | null;
  vending?: { coins: number; inspected: boolean; items: readonly { id: string; price: number }[] };
};

/** Translate menu argument IDs to the identities used by the executor.
 * No effect or preferred response is specified by this adapter. */
export function actionEvidenceQuery({ menu, garden, needs, goal, vending, mealsOnly }: Context): Query {
  const options: Option[] = offeredMeals(menu);
  // Existing evidence may still use the former fruit action name.
  for (const { target } of [...options]) {
    if (isFruit(target)) options.push({ action: "eat_fruit", target });
  }
  // Keep direct meal recall independent of remote locations, resources and other actions.
  if (mealsOnly) return { options, unifiedMeals: true, needs, goal };
  const resources = new Set(needs);
  const full = garden.inventoryUsed >= garden.capacity;
  if (full) resources.add("bagSlotsFree");
  const carried = [
    ...new Set([...menu.heldFruit, ...menu.heldFlowerKinds, ...garden.inventory.map((i) => i.kind)]),
  ];
  const targets: Record<string, readonly string[]> = {
    harvest_crop: garden.plots
      .filter((p) => p.ready && menu.harvestPlotIds?.includes(p.id))
      .map((p) => p.crop ?? "turnip"),
    buy_item: menu.vendingItemIds,
    edit_wildflower_patch: menu.editFlowerPatchIds??[],
    sell_item: menu.saleItems,
    discard_fruit: menu.discardFruitChoices ?? menu.heldFruit,
    discard_wildflower: menu.heldFlowerKinds,
  };
  for (const action of menu.tools) {
    for (const target of new Set(targets[action] ?? [])) {
      const conditions = full ? ["bag_full"] : [];
      if (action === "buy_item" && vending && (target==="trowel"||vending.inspected)) {
        const price = target==="trowel"?itemDefinition("trowel").buyPrice:vending.items.find((i) => i.id === target)?.price;
        if (price !== undefined && price > vending.coins) {
          resources.add("coins");
          conditions.push("insufficient_coins");
        }
      }
      options.push({ action, target, conditions });
    }
  }
  if (menu.saleQuote) options.push({ action: "sell_item", target: menu.saleQuote.item });
  return { options, unifiedMeals: true, needs: [...resources], goal, carried, locations: menu.travelObjectIds };
}

export type OutcomeRecallContext = Omit<Context, "needs" | "mealsOnly"> & {
  fullness: number;
  scope: "contextual" | "meals" | "experiment";
  foodTrees?: readonly { id: string; seen_fruit: string | null; last_seen_stock: number | null }[];
};

/** Both cognition paths use the same observed outcomes and prompt allowance. */
export async function recallActionOutcomes(db: D1Database, context: OutcomeRecallContext) {
  const { menu, fullness, scope, foodTrees = [] } = context;
  const needs = fullness < 0.65 ? ["fullness"] : [];
  const query = actionEvidenceQuery({ ...context, needs, mealsOnly: scope === "meals" });
  if (scope === "contextual" && needs.length) {
    const knownDestinations = new Set([...menu.pickTreeIds, ...(menu.travelObjectIds ?? [])]);
    const observedFruits = new Set(foodTrees.flatMap(tree =>
      tree.seen_fruit && isFruit(tree.seen_fruit) && (tree.last_seen_stock ?? 0) > 0 && knownDestinations.has(tree.id) ? [tree.seen_fruit] : [],
    ));
    for (const target of observedFruits) {
      for (const action of ["eat_item", "eat_fruit"]) {
        if (!query.options.some(option => option.action === action && option.target === target)) {
          query.options.push({ action, target });
        }
      }
    }
  }
  const ordinary=await actionOutcomeFacts(db, query);
  // Gathering decisions happen before an item is carried, even when fullness
  // is comfortable. Recall prior effects for known sources at that point,
  // not just after collection. Restrict extra recall to contextual cognition.
  const sourceIds=new Set([...menu.pickTreeIds,...(menu.travelObjectIds??[])]);
  const relevantTrees=needs.length?foodTrees:foodTrees.filter(t=>sourceIds.has(t.id));
  const meals=await measuredMealFacts(db,menu,relevantTrees,needs.length>0||scope==="contextual");
  const targets=new Set(meals.map(m=>m.target));
  const other=ordinary.filter(fact=>{
    const match=/^eat_(?:item|fruit)\(([^)]+)\): fullness /.exec(fact);
    return !match||!targets.has(match[1]);
  });
  const facts:string[]=[];
  for(const fact of [...meals.map(m=>m.fact),...other]){
    const next=[...facts,fact];
    if(new TextEncoder().encode(JSON.stringify({observedActionHistory:next})).length<=384)facts.push(fact);
    if(facts.length===4)break;
  }
  return facts;
}

const signed = (n: number) => {
  const x = Math.round(n * 100) / 100;
  return (x > 0 ? "+" : "") + x;
};
function describeEffect(e: Effect) {
  const observed =
    e.minimum === e.maximum
      ? signed(e.minimum)
      : `mean ${signed(e.total / e.samples)} [${signed(e.minimum)},${signed(e.maximum)}]`;
  return `${e.metric} ${observed} (n=${e.samples})`;
}

function describe({ outcome: o, effects, observations }: Evidence, action = o.action) {
  const label = `${action}(${o.target})`;
  if (o.result === "blocked") return `${label} failed with ${o.condition} (n=${observations})`;
  const changes = effects.map(describeEffect);
  for (const t of o.transitions ?? []) changes.push(`last ${t.fact} ${t.before}→${t.after}`);
  return `${label}${o.location ? " (last at " + o.location + ")" : ""}: ${changes.join(", ")}`;
}

/** Rank evidence by relevance only. The sign and magnitude of a measured
 * change never affect its rank. Ties use a stable identity, independent of value. */
export async function actionOutcomeFacts(
  db: D1Database,
  { options, needs, goal, unifiedMeals = false, carried = [], locations = [] }: Query,
): Promise<string[]> {
  const candidates = new Set<string>();
  for (const option of options) {
    for (const condition of ["", ...(option.conditions ?? [])]) {
      const id = key(option.action, option.target, condition);
      candidates.add(id);
    }
  }
  const evidence = await readEvidence(db, [...candidates].slice(0, 48), carried, locations);
  const words = new Set(goal?.toLowerCase().split(/[^a-z0-9]+/));
  const matches = (name: string) =>
    name
      .replace(/([A-Z])/g, " $1")
      .toLowerCase()
      .split(/[ _]/)
      .some((w) => words.has(w));
  const ranked = [];
  for (const [id, entry] of evidence) {
    const option = entry.outcome;
    const related = entry.effects.some((e) => needs.includes(e.metric) || matches(e.metric));
    if (!candidates.has(id) && (option.result === "blocked" || !related)) continue;
    const legacyMeal = unifiedMeals && option.action === "eat_fruit" && isFruit(option.target);
    const action = legacyMeal ? "eat_item" : option.action;
    const canonicalId = legacyMeal ? key(action, option.target, option.result === "blocked" ? option.condition : "") : id;
    // Give the model one fact per fruit. Prefer eligible evidence written by
    // the unified action; fall back to its old entry without rewriting D1.
    if (legacyMeal) {
      const current = evidence.get(canonicalId);
      if (current && (candidates.has(canonicalId) || (current.outcome.result !== "blocked" &&
        current.effects.some((e) => needs.includes(e.metric) || matches(e.metric))))) continue;
    }
    const topical = matches(action) || matches(option.target);
    // A matching past condition has the same weight as a matching metric.
    const rank = (related || option.result === "blocked" ? 2 : 0) + (topical ? 1 : 0);
    ranked.push({ id: canonicalId, rank, fact: describe(entry, action) });
  }
  const facts: string[] = [];
  for (const { fact } of ranked.sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id))) {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ observedActionHistory: [...facts, fact] }),
    ).length;
    if (bytes <= 384) facts.push(fact);
    if (facts.length === 4) break;
  }
  return facts;
}
