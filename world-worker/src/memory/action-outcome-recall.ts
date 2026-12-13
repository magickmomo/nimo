import { offeredMeals, type ActionMenu } from "../action-menu";
import type { GardenState } from "../garden";
import { key, readEvidence, type Evidence, type Effect } from "./action-evidence";

type Option = { action: string; target: string; conditions?: string[] };
type Query = {
  options: Option[];
  focus?: { metric: string; value: number; condition: string };
  carried?: string[];
  locations?: string[];
  needs: readonly string[];
  goal?: string | null;
};
type Context = {
  menu: ActionMenu;
  mealsOnly?: boolean;
  resourcesOnly?: boolean;
  garden: GardenState;
  needs: readonly string[];
  goal?: string | null;
  vending?: { coins: number; inspected: boolean; items: readonly { id: string; price: number }[] };
};

/** Translate menu argument IDs to the identities used by the executor.
 * No effect or preferred response is specified by this adapter. */
export function actionEvidenceQuery({
  menu,
  garden,
  needs,
  goal,
  vending,
  mealsOnly,
  resourcesOnly,
}: Context): Query {
  const options: Option[] = offeredMeals(menu);
  // Keep direct meal recall independent of remote locations, resources and other actions.
  if (mealsOnly) return { options, needs, goal };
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
    sell_item: menu.saleItems,
    discard_wildflower: menu.heldFlowerKinds,
    discard_fruit: menu.discardFruitChoices ?? menu.heldFruit,
  };
  for (const action of menu.tools) {
    for (const target of new Set(targets[action] ?? [])) {
      const conditions = full ? ["bag_full"] : [];
      if (action === "buy_item" && vending?.inspected) {
        const price = vending.items.find((i) => i.id === target)?.price;
        if (price !== undefined && price > vending.coins) {
          resources.add("coins");
          conditions.push("insufficient_coins");
        }
      }
      options.push({ action, target, conditions });
    }
  }
  if (menu.saleQuote) options.push({ action: "sell_item", target: menu.saleQuote.item });
  // Experimental projection. Match the observed constraint, never a proposed solution.
  const focus =
    resourcesOnly && full
      ? { metric: "bagSlotsFree", condition: "bag_full", value: garden.capacity - garden.inventoryUsed }
      : resourcesOnly && resources.has("coins") && vending?.inspected
        ? { metric: "coins", condition: "insufficient_coins", value: vending.coins }
        : undefined;
  return { options, needs: [...resources], goal, carried, locations: menu.travelObjectIds, focus };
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

function describe({ outcome: o, effects, observations }: Evidence, metricsOnly = false) {
  const label = `${o.action}(${o.target})`;
  if (o.result === "blocked") return `${label} failed with ${o.condition} (n=${observations})`;
  const changes = effects.map(describeEffect);
  if (!metricsOnly)
    for (const t of o.transitions ?? []) changes.push(`last ${t.fact} ${t.before}→${t.after}`);
  return `${label}${o.location ? " (last at " + o.location + ")" : ""}: ${changes.join(", ")}`;
}

/** Rank evidence by relevance only. The sign and magnitude of a measured
 * change never affect its rank. Ties use a stable identity, independent of value. */
export async function actionOutcomeFacts(
  db: D1Database,
  { options, needs, goal, carried = [], locations = [], focus }: Query,
  complete = false,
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
    const topical = matches(option.action) || matches(option.target);
    if (!candidates.has(id) && (option.result === "blocked" || !related)) continue;
    // A matching past condition has the same weight as a matching metric.
    const rank = (related || option.result === "blocked" ? 2 : 0) + (topical ? 1 : 0);
    if (focus) {
      // Preserve the same rank and tie order for a matched comparison.
      const effects = entry.effects.filter((e) => e.metric === focus.metric);
      if (option.result === "blocked") {
        if (option.condition !== focus.condition) continue;
      } else if (!effects.length) continue;
      ranked.push({ id, rank, fact: describe({ ...entry, effects }, true) });
    } else ranked.push({ id, rank, fact: describe(entry) });
  }
  // Keep selection and the 384-byte ranking budget identical across arms.
  // Expand only the selected observations in the isolated complete-effects trial.
  const selected: string[] = [];
  const facts: string[] = [];
  for (const { id, fact } of ranked.sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id))) {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ observedActionHistory: [...facts, fact] }),
    ).length;
    if (bytes <= 384) {
      facts.push(fact);
      selected.push(id);
    }
    if (facts.length === 4) break;
  }
  return complete && focus ? selected.map(id => describe(evidence.get(id)!)) : facts;
}
