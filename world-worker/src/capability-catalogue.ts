import {isAllotmentSeed} from "../../shared/world-model/allotment-crops";
import { objectById } from "../../shared/world-model/world-map";
import type { ActionMenu } from "./action-menu";
import type { GardenState } from "./garden";
import {FLOWER_PICK_REQUIRED_SLOTS} from "./wildflowers";
import {itemDefinition,isSaleableItem} from "../../shared/world-model/item-registry";

/** Stable world mechanics, separate from the location-specific executable menu.
 * These are prerequisites and observations, NOT a plan or permission to call tools.
 * This is rebuilt every decision from current inventory and known objects.
 */
export type Capability = {
  action: string;
  availableNow: boolean;
  purpose: string;
  requirements: string[];
};

/** One compact row for the carried items the shop buys, using the same
 * registry as transaction execution. Away from the shop, group identical effects. */
function shopSaleHint(kinds:readonly string[],freeSlots:number):string|null {
  const groups=new Map<string,string[]>();
  for(const kind of new Set(kinds.filter(isSaleableItem))){
    const {saleValue,slotCost}=itemDefinition(kind);
    const effect=`+${saleValue} coin${saleValue===1?"":"s"}, +${slotCost} bag slot${slotCost===1?"":"s"} (${freeSlots+slotCost} free after)`;
    groups.set(effect,[...(groups.get(effect)??[]),kind]);
  }
  return groups.size ? "At store_001, per item: "+[...groups].map(([effect,items])=>items.join("/")+" = "+effect).join("; ") : null;
}

function shopInventory(menu:ActionMenu):string|null {
  const rows=menu.saleItems.filter(isSaleableItem).flatMap(kind=>{
    const held=menu.saleCounts?.get(kind)??0;
    return held>0 ? [`${kind} ×${held} at ${itemDefinition(kind).saleValue}`] : [];
  });
  return rows.length ? "Shop (coins each): "+rows.join("; ") : null;
}

export function buildCapabilityCatalogue(
  menu: ActionMenu,
  garden: GardenState,
  food: {inventory:{fruit:string}[]; capacity:number; trees:{id:string;last_seen_stock:number|null}[]},
  vending: {inspected:boolean;coins:number;items:readonly {readonly id:string;readonly price:number}[]},
  knownObjectIds: readonly string[],
  projectShopEffects=true,
): Capability[] {
  const known = new Set(knownObjectIds);
  const supplies = garden.inventory;
  const hasSeed = supplies.some(item=>isAllotmentSeed(item.kind));
  const hasCan = supplies.find(item=>item.kind === "watering_can");
  const knownPlot = knownObjectIds.some(id=>objectById(id)?.kind==="plot");
  const canSellHere=menu.tools.includes("sell_item");
  const carriedKinds=[...supplies.map(i=>i.kind),...food.inventory.map(i=>i.fruit),...(menu.heldFlowerKinds??[])];
  const quote=menu.saleQuote;
  const saleHint=quote?`Shop: how many ${quote.item} to sell? 1–${quote.max} or cancel. ${quote.price} coin(s) each.`:canSellHere
    ? shopInventory(menu)
    : projectShopEffects&&known.has("store_001")?shopSaleHint(carriedKinds,garden.capacity-garden.inventoryUsed):null;
  const room = garden.inventoryUsed < garden.capacity;

  const items = [
    ["ask_oracle","Explore questions about the world beyond this one: sciences, arts, nature, cultures, technology, computing and unexpected interests",["Come within two cardinal steps of the ancient Oracle monument","The Oracle must not be processing another question"]],
    ["expand_world","Propose adding an object or changing an existing part of your world for creator review; nothing changes until implemented",["Describe the intended change and your reason"]],
    ["write_document","Write or revise a short virtual text document",["Workspace must have room for new files; existing documents can be revised"]],
    ["travel_to_object","Travel to a visible object; the engine selects a reachable adjacent tile",["Object must be visible and reachable"]],
    ["travel_to","Travel to a reachable walkable location",["Destination must be reachable and unblocked"]],
    ["inspect","Examine an adjacent object",["Stand next to an inspectable object; repeated inspection may be restricted"]],
    ["remember_object","Record a label or note for a known object",["Object must be known and eligible for a note"]],
    ["drop_item","Drop a carried item; a pot needs an empty tile",["Carry the exact item ID"]],
    ["pick_up_item","Collect a loose ground item",["Stand on or next to the exact item","Have a free bag slot"]],
    ["fill_pot","Fill an empty pot with soil",["Trowel; beside empty allotment"]],
    ["plant_pot_seed","Plant tree seed in pot",["Soil-filled pot and exact carried seed"]],
    ["water_pot","Water once; sapling after 5 minutes",["Dry planted pot and water in can"]],
    ["pick_fruit","Collect fruit from a tree; 10% chance of a matching tree seed",["Stand next to a stocked fruit tree","Have a free inventory slot"]],
    ["pick_flowers","Pick one wildflower from a blooming patch; each pick has a one-in-five chance to yield a seed",[
      "Stand on the patch or one tile north, south, east, or west",
      "The patch must have at least one bloom",
      garden.capacity-garden.inventoryUsed>=FLOWER_PICK_REQUIRED_SLOTS?"One free slot for the flower; bonus seed falls if full":`Picking needs one free slot for the flower; free ${FLOWER_PICK_REQUIRED_SLOTS-Math.max(0,garden.capacity-garden.inventoryUsed)} more slot(s)`
    ]],
    ["plant_wildflower_seed","Plant a gathered flower seed in open grass",[
      "Carry a flower seed",
      "Choose an empty cardinally adjacent grass tile, away from buildings and planted patches"
    ]],
    ["rest","Sit quietly at the garden nook bench; currently has no effect on meters",[
      known.has("garden_nook_001")?"Stand directly adjacent to garden_nook_001 at (6,13)":"Find the garden nook near (6,13)",
      "This is an optional pause, not a cure for hunger or curiosity"
    ]],
    ["eat_item","Eat a carried edible item",["Carry the item being eaten"]],
    ["discard_fruit","Discard carried fruit",["Carry the fruit being discarded"]],
    ["buy_item","Buy supplies at vending; pot or trowel at store",[
      "Store: pot 2 coins, trowel 5; each one slot. Vending: stand adjacent",
      vending.inspected ? "Machine has been inspected" : "Inspect the machine to learn its stock and prices",
      "Have enough coins; bag items also need free space",
    ]],
    ["inspect_artwork","Pay 10 coins to receive an image-based visual report for one completed drawing",["Have at least 10 coins","Choose a finished drawing that has not already been inspected","The same finished drawing can only receive one successful paid inspection"]],
    ["start_sketch","Begin a drawing; paper is a hex colour or null for parchment",["Purchase the reusable sketchpad at the vending machine","Finish an existing sketch before opening another"]],
    ["draw_strokes","Pencil or brush; line has optional waypoints, curve has one control point",["Own the sketchpad","Have an unfinished sketch","240×180; up to eight marks"]],
    ...(menu.drawingProgram?([["draw_program","Create, edit or reuse named procedural drawing groups",["Active sketch; bounded drawing language"]]] as const):[]),
    ["finish_sketch","Finish or abandon the drawing on the current page",["Own the sketchpad","Have an unfinished sketch"]],
    ["take_can","Collect a watering can from the well",[
      known.has("well_001") ? "Stand adjacent to well_001" : "Find the well",
      hasCan ? "Already carrying a watering can" : "Have room to carry a watering can",
    ]],
    ["fill_can","Refill a watering can at the well",[
      known.has("well_001") ? "Stand adjacent to well_001" : "Find the well",
      hasCan ? "Carrying a watering can ("+hasCan.water_units+"/3 water units)" : "First obtain a watering can",
      "Can must not already be full",
    ]],
    ["plant_seed","Plant a seed packet in an empty garden plot",[
      knownPlot ? "Stand adjacent to a known empty plot" : "Find a garden plot",
      hasSeed ? "Seed packet held" : "Obtain a seed packet first",
    ]],
    ["water_plot","Water a planted, dry garden plot",[
      knownPlot ? "Stand adjacent to a known planted plot" : "Find a garden plot",
      hasCan ? "Watering can holds "+hasCan.water_units+" uses" : "Obtain a watering can",
      "Plot must have been planted and not yet watered",
    ]],
    ["harvest_crop","Harvest a fully grown crop",[
      knownPlot ? "Stand adjacent to a known ready plot" : "Find a garden plot",
      room ? "Inventory has room" : "Free an inventory slot",
      "Crop must have finished growing",
    ]],
    ["sell_item","Sell carried saleable items for coins",[
      saleHint??(known.has("store_001")?"Stand adjacent to store_001 with a saleable item":"Find the general store"),
    ]],
  ] as const;
  return items.filter(([action])=>(action!=="rest"||!menu.restDisabled)&&(action!=="write_document"||!menu.documentsDisabled)).map(([action,purpose,requirements])=>({
    action,purpose,requirements:[...requirements],availableNow:menu.tools.includes(action),
  }));
}
