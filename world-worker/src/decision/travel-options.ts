import {allotmentBlocker} from "./allotment-capabilities";
import {harvestResourceBlocker,purchaseResourceBlocker} from "../../../shared/world-model/interaction-resources";
import {ORACLE_ID} from "../oracle";
import {TERMINAL_ID} from "../../../shared/world-model/terminal";
import {objectTravelDestination} from "../navigation";
import type {ActionMenu} from "../action-menu";
import type {DecisionTool} from "../decision-schema";
import type {DecisionContext} from "./decide";

type TravelContext = Pick<DecisionContext,"menu"|"perception"|"garden"|"vending"|"food"|"sketchbook"> & {
  terminalAvailable:boolean;
  oracleBlocker:string|null;
  stockedTrees:ReadonlySet<string>;
};

export function travelOptions(context:TravelContext) {
  const {menu,perception,garden,vending,food,sketchbook}=context;
  const options:ActionMenu={...menu,tools:[...menu.tools],pickTreeIds:[...menu.pickTreeIds],
    harvestPlotIds:[...menu.harvestPlotIds??[]],vendingItemIds:[...menu.vendingItemIds]};
  const routes=new Map<string,string>();
  const local=new Set<string>();
  const missing:string[]=[];
  const position={x:perception.position.x-1,y:perception.position.y-1};
  function offer(action:string,destination:string,near:boolean,blocker:string|null,id?:string){
    const key=id?action+"("+id+")":action;
    if(blocker){
      missing.push(key+" "+blocker);
      return;
    }
    if(near){
      local.add(key);
      return;
    }
    if(!menu.travelObjectIds?.includes(destination))return;
    try{objectTravelDestination(position,destination,perception);}
    catch{return;}
    routes.set(key,destination);
    if(!options.tools.includes(action))options.tools.push(action);
    if(id&&action==="pick_fruit")options.pickTreeIds.push(id);
    if(id&&action==="harvest_crop")options.harvestPlotIds=[...options.harvestPlotIds??[],id];
    if(id&&action==="buy_item")options.vendingItemIds.push(id);
  }
  const describe=(blocker:ReturnType<typeof purchaseResourceBlocker>)=>blocker
    ?(blocker.reason==="bag_full"?"slots":"coins")+" short "+blocker.missing:null;
  offer("ask_oracle",ORACLE_ID,menu.tools.includes("ask_oracle"),context.oracleBlocker);
  offer("write_code_draft",TERMINAL_ID,menu.tools.includes("write_code_draft"),
    context.terminalAvailable?null:"terminal unavailable today");
  for(const tree of food.trees){
    if(!(tree.last_seen_stock && tree.last_seen_stock>0))continue;
    offer("pick_fruit",tree.id,menu.pickTreeIds.includes(tree.id),
      !context.stockedTrees.has(tree.id)?"out of stock":garden.inventoryUsed>=garden.capacity?"bag full":null,tree.id);
  }
  for(const plot of garden.plots){
    const visible=perception.visibleObjects.find(o=>o.id===plot.id);
    if(!visible||visible.position.x!==plot.x+1||visible.position.y!==plot.y+1)continue;
    offer("harvest_crop",plot.id,menu.gardenPlotIds.includes(plot.id),
      allotmentBlocker("harvest_crop",plot,garden)?(plot.ready?describe(harvestResourceBlocker(plot.crop??"turnip",garden))??"crop "+plot.stage:"crop "+plot.stage):null,plot.id);
  }
  if(!vending.inspected)missing.push("buy_item needs vending inspection");
  for(const item of vending.items){
    if(!item.available||item.id==="sketchpad"&&sketchbook.owned)continue;
    offer("buy_item",vending.machineId,menu.vendingItemIds.includes(item.id),
      describe(purchaseResourceBlocker(item.id,vending.coins,garden)),item.id);
  }
  if(menu.worldEditing&&!garden.inventory.some(i=>i.kind==="trowel"))
    offer("buy_item","store_001",menu.vendingItemIds.includes("trowel"),
      describe(purchaseResourceBlocker("trowel",vending.coins,garden)),"trowel");
  function key(tool:DecisionTool){
    switch(tool.name){
      case "pick_fruit":return "pick_fruit("+tool.treeId+")";
      case "harvest_crop":return "harvest_crop("+tool.plotId+")";
      case "buy_item":return "buy_item("+tool.itemId+")";
      default:return tool.name;
    }
  }
  return {
    options,
    availability:{
      availableHere:menu.tools,
      ...(menu.saleQuote?{sale:menu.saleQuote}:{}),
      ...(menu.socialDraftSketchIds?.length?{socialDraftSketchIds:menu.socialDraftSketchIds}:{}),
      ...(menu.flowerPlantDirections.length?{flowerPlantDirections:menu.flowerPlantDirections}:{}),
      travelIncluded:Object.fromEntries(routes),missing,
      locations:{terminal:"write_code_draft",oracle:"ask_oracle",plots:"garden actions"},
    },
    destination:(tool:DecisionTool)=>routes.get(key(tool)),
    stillAvailable:(tool:DecisionTool)=>local.has(key(tool)),
  };
}
export type TravelOptions=ReturnType<typeof travelOptions>;
