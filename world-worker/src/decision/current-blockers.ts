import { describeResourceBlocker,harvestResourceBlocker,purchaseResourceBlocker } from "../../../shared/world-model/interaction-resources";
import { isItemKind } from "../../../shared/world-model/item-registry";
import type { ActionMenu } from "../action-menu";
import type { GardenState } from "../garden";

/** Project only current engine blockers for actions the model can actually try. */
export function currentInteractionBlockers(menu:ActionMenu,garden:GardenState,coins:number) {
  const harvests=menu.tools.includes("harvest_crop")?garden.plots
    .filter(p=>p.ready&&menu.harvestPlotIds?.includes(p.id))
    .map(p=>({id:p.id,blocker:harvestResourceBlocker(p.crop??"turnip",garden)})):[];
  const blockedHarvests=harvests.flatMap(({id,blocker})=>blocker?[[id,describeResourceBlocker(blocker)]]:[]);
  const common=blockedHarvests[0]?.[1];
  const harvest=blockedHarvests.length&&blockedHarvests.length===harvests.length&&blockedHarvests.every(([,m])=>m===common)
    ?common:blockedHarvests.length?Object.fromEntries(blockedHarvests):undefined;
  const buying=menu.tools.includes("buy_item")?Object.fromEntries(menu.vendingItemIds.flatMap(id=>{
    const blocker=isItemKind(id)?purchaseResourceBlocker(id,coins,garden):null;
    return blocker?[[id,describeResourceBlocker(blocker)]]:[];
  })):{};
  return {
    ...(harvest?{harvest_crop:describeResourceBlocker(harvest)}:{}),
    ...(Object.keys(buying).length?{buy_item:buying}:{}),
  };
}
