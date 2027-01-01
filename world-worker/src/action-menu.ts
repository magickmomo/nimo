import {nurseryActions,nurseryOffers,type NurseryObservation} from "./decision/nursery-capabilities";
import {physicalItemOffers,physicalItemActions,type PhysicalObservation} from "./decision/physical-item-capabilities";
import {utilityOffers,type UtilityObservation} from "./decision/utility-capabilities";
import {allotmentMenuTargets} from "./decision/allotment-capabilities";
import {PROJECT_TEXT_LIMITS,PROJECT_NEXT_STEP_GUIDANCE,PROJECT_PROGRESS_GUIDANCE} from "./projects";
import type { SaleQuote } from "./garden";
import type { PriorityPolicy } from "./priority-policy";

export const WEBSITE_ACTION="manage_website" as const;
export const TERMINAL_ACTION="write_code_draft" as const;

export const PROPOSE_MARKER="propose_discovery_marker";
export const INSPECT_MARKER="inspect_discovery_marker";
export const DRAFT_ACTION = "draft_social_post" as const;

type Direction = "north" | "south" | "east" | "west";
type PerceivedDirection = {direction:Direction;canInspect:boolean;objectId:string|null};
type MemObject = {id:string};
export type ActionMenu = {
  tools: string[];
  physicalItems?: PhysicalObservation;
  nursery?: NurseryObservation;
  websiteProjects?:boolean;
  websitePublishing?:boolean;
  websiteResult?:Record<string,unknown>;
  websiteCard?:import("./website-lifecycle").WebsiteCard;
  websiteInteraction?:import("./website-interaction").WebsiteInteraction;
  createdTools?: readonly import('./created-tools').UtilitySummary[];
  utilityDryRun?: boolean;
  utilityObservation?: UtilityObservation;
  inspectDirections: Direction[];
  noteObjectIds: string[];
  pickTreeIds: string[];
  edibleItems?: readonly string[];
  heldFruit: ("amber"|"blue"|"red")[];
  discardFruitChoices?: ActionMenu["heldFruit"];
  vendingItemIds: string[];
  gardenPlotIds: string[];
  waterPlotIds?: readonly string[];
  wateringHint?:string;
  plantPlotIds?: readonly string[];
  harvestPlotIds?: readonly string[];
  gardenSeedIds?: readonly string[];
  gardenTools: string[];
  saleItems: string[];
  saleCounts?: ReadonlyMap<string,number>;
  saleQuote?: SaleQuote;
  projectIds: number[];
  sketchIds: number[];
  drawingProgram?:boolean;
  galleryChoices?:readonly {id:number;title:string}[];
  inspectArtworkIds: number[];
  flowerPatchIds: string[];
  worldEditing?:{patchCount:number;patchLimit:number};
  editFlowerPatchIds?:string[];
  editFlowerDirections?:Direction[];
  flowerPickBagBlocked?: true;
  flowerPlantDirections: Direction[];
  heldFlowerKinds: ("wildflower"|"flower_seed")[];
  restAtNook:boolean;
  restAnywhere?:boolean;
  restDisabled?:boolean;
  documentsDisabled?:boolean;
  socialDraftSketchIds?:readonly number[];
  travelObjectIds?:string[];
  discoveryMarker?:{status:"placed"|"awaiting_approval";at:{x:number;y:number}};
};
/** Food identity follows the executable menu. Retain original fruit keys for existing saves. */
export function offeredMeals(menu:ActionMenu){
  return [
    ...(menu.tools.includes("eat_item")?(menu.edibleItems??[]).map(target=>({action:"eat_item",target})):[]),
  ];
}

const dir = (d:string):d is Direction => ["north","south","east","west"].includes(d);

/** Build actual offered actions from verified perception and persistent memory.
 * An object remains visible even when inspection is unavailable. */
export function buildActionMenu(
  priority: PriorityPolicy,
  directions: readonly PerceivedDirection[],
  seenObjectIds: readonly string[],
  objects: readonly MemObject[],
  hasPendingVisitor = false,
  food: {trees:{id:string;last_seen_stock:number|null}[];inventory:{fruit:"amber"|"blue"|"red"}[];capacity:number}={trees:[],inventory:[],capacity:9},
  adjacentTreeIds: readonly string[] = [],
  vending:{adjacent:boolean;inspected:boolean;itemIds:string[]}={adjacent:false,inspected:false,itemIds:[]},
  garden:{plotIds:string[];tools:string[];saleItems:string[];saleCounts?:ReadonlyMap<string,number>;saleQuote?:SaleQuote;waterPlotIds?:readonly string[];plantPlotIds?:readonly string[];harvestPlotIds?:readonly string[];seedIds?:readonly string[]}={plotIds:[],tools:[],saleItems:[]},
  projects:{canCreate:boolean;editableIds:number[]}={canCreate:false,editableIds:[]},
  sketchbook:{owned:boolean;activeId:number|null;strokeCount?:number}={owned:false,activeId:null},
  oracle:{adjacent:boolean;busy:boolean;coins:number;free?:boolean}={adjacent:false,busy:false,coins:0},
  inspectableArtworkIds: readonly number[] = [],
  flowers:{pickableIds:string[];plantDirections:Direction[];carriedKinds:("wildflower"|"flower_seed")[]}
   ={pickableIds:[],plantDirections:[],carriedKinds:[]},
  restAtNook=false,
  travelObjectIds:string[]=[],
):ActionMenu {
  if(hasPendingVisitor) return {tools:[],inspectDirections:[],noteObjectIds:[],pickTreeIds:[],heldFruit:[],vendingItemIds:[],gardenPlotIds:[],gardenTools:[],saleItems:[],projectIds:[],sketchIds:[],inspectArtworkIds:[],flowerPatchIds:[],flowerPlantDirections:[],heldFlowerKinds:[],restAtNook:false};
  const inspectDirections = directions
    .filter(d=>d.canInspect && d.objectId && !priority.blockedInspectIds.includes(d.objectId) && dir(d.direction))
    .map(d=>d.direction);
  const knownIds = new Set(objects.map(o=>o.id));
  const noteObjectIds = [...new Set(seenObjectIds)]
    .filter(id=>knownIds.has(id) && !priority.blockedNoteIds.includes(id))
    .sort();
  // Object travel chooses a cardinally adjacent tile. If we are already
  // beside the object it would choose the current tile and do nothing.
  const adjacentObjectIds = new Set(directions.map(d=>d.objectId));
  const travelTargets = travelObjectIds.filter(id=>!adjacentObjectIds.has(id));
  const tools = ["write_document","travel_to","expand_world","read_document","search_memory"];
  if(travelTargets.length)tools.push("travel_to_object");
  if(inspectDirections.length) tools.push("inspect");
  if(noteObjectIds.length) tools.push("remember_object");
  // Let nearby stocked trees explain a full bag instead of hiding Pick.
  const pickTreeIds=adjacentTreeIds.filter(id=>food.trees.some(t=>t.id===id && (t.last_seen_stock??0)>0));
  const heldFruit=[...new Set(food.inventory.map(item=>item.fruit))];
  if(pickTreeIds.length)tools.push("pick_fruit");
  if(heldFruit.length)tools.push("eat_item","discard_fruit");
  const vendingItemIds=vending.adjacent&&vending.inspected?vending.itemIds:[];
  if(vendingItemIds.length)tools.push("buy_item");
  tools.push(...garden.tools);
  if(oracle.adjacent&&!oracle.busy&&(oracle.free||oracle.coins>=10))tools.push("ask_oracle");
  if(projects.canCreate)tools.push("create_project");
  if(projects.editableIds.length)tools.push("update_project");
  if(sketchbook.owned){
    if(sketchbook.activeId===null)tools.push("start_sketch");
    else {
      tools.push("draw_strokes","set_sketch_paper","review_sketch","finish_sketch");
      if((sketchbook.strokeCount??0)>0)tools.push("undo_sketch_stroke");
    }
  }
  if(inspectableArtworkIds.length)tools.push("inspect_artwork");
  if(flowers.pickableIds.length)tools.push("pick_flowers");
  if(flowers.plantDirections.length&&flowers.carriedKinds.includes("flower_seed"))tools.push("plant_wildflower_seed");
  if(flowers.carriedKinds.length)tools.push("discard_wildflower");
  if(restAtNook)tools.push("rest");
  return {tools,inspectDirections,noteObjectIds,pickTreeIds,heldFruit,edibleItems:heldFruit,vendingItemIds,gardenPlotIds:garden.plotIds,waterPlotIds:garden.waterPlotIds,plantPlotIds:garden.plantPlotIds,harvestPlotIds:garden.harvestPlotIds,gardenSeedIds:garden.seedIds,gardenTools:garden.tools,saleItems:garden.saleItems,saleCounts:garden.saleCounts,...(garden.saleQuote?{saleQuote:garden.saleQuote}:{}),projectIds:projects.editableIds,sketchIds:sketchbook.activeId===null?[]:[sketchbook.activeId],inspectArtworkIds:[...inspectableArtworkIds],flowerPatchIds:flowers.pickableIds,flowerPlantDirections:flowers.plantDirections,heldFlowerKinds:flowers.carriedKinds,restAtNook,travelObjectIds:travelTargets};
}

export function withGalleryChoices(menu:ActionMenu,choices:readonly {id:number;title:string}[]):ActionMenu {
  return choices.length&&menu.tools.length ? {...menu,tools:[...menu.tools,"hang_artwork"],galleryChoices:choices}:menu;
}

export function withSocialDraft(menu:ActionMenu, sketchIds?:readonly number[]):ActionMenu {
  return sketchIds&&menu.tools.length ? {...menu,tools:[...menu.tools,DRAFT_ACTION],socialDraftSketchIds:sketchIds}:menu;
}

const string = (_maxLength:number) => ({type:"string"});
// Keep strict provider-compatible string schemas; describe the character limit
// explicitly instead of adding a potentially unsupported JSON Schema keyword.
const projectText=(field:keyof typeof PROJECT_TEXT_LIMITS,guidance:string)=>({
  type:"string",description:`Maximum ${PROJECT_TEXT_LIMITS[field]} characters. ${guidance}`,
});
const nullableString = (_maxLength:number) => ({type:["string","null"]});
const obj=(properties:Record<string,unknown>)=>({
  type:"object",properties,required:Object.keys(properties),additionalProperties:false,
});

const integer = { type: "integer" };
const point = { type: "array", minItems: 2, maxItems: 2, items: integer };
const shape = (...names: string[]) => ({ type: "string", enum: names });

const drawingStrokesSchema = {
  type: "array", minItems: 1, maxItems: 8,
  items: obj({
    media: { type: "string", enum: ["pencil", "brush", "eraser"] },
    color: { type: "string" },
    width: integer, opacity: {type:["number","null"]},
    geometry: { anyOf: [
      obj({ shape: shape("line","polygon","ellipse"), points: { type: "array", minItems: 2, maxItems: 24, items: point } }),
      obj({ shape: shape("curve"), start: point, control: point, end: point }),
    ] },
  }),
};

/** Constrained response schema: an unavailable tool or target cannot be selected
 * through the model's structured output interface. Runtime checks still apply. */
export function decisionResponseFormat(menu:ActionMenu, hasPendingVisitor=false,catalogue=false,remoteHarvestIds?:readonly string[]) {
  const variants:unknown[]=[{type:"null"}];
  if(!hasPendingVisitor) {
    const utility=menu.utilityObservation&&!catalogue?utilityOffers(menu.utilityObservation):undefined;
    const operations=utility?[(utility.newId||utility.save.length)?"save":null,...(["test","register","unregister"] as const).filter(op=>utility[op].length)].filter((op):op is "save"|"test"|"register"|"unregister"=>op!==null):undefined;
    if(menu.createdTools!==undefined&&(catalogue||menu.tools.includes("manage_tool")))variants.push(obj({
      name:{type:"string",enum:["manage_tool"]},operation:{type:"string",enum:menu.utilityDryRun?(menu.createdTools.some(t=>!t.reviewRequested)?["save","test"]:["save"]):(operations??["save","test","register","unregister"])},
      toolId:string(32),description:nullableString(120),source:nullableString(4000),
    }));
    if(!menu.utilityDryRun&&menu.createdTools!==undefined&&(catalogue||menu.tools.includes("run_tool")))variants.push(obj({
      name:{type:"string",enum:["run_tool"]},toolId:utility?{type:"string",enum:utility.run}:string(32),
    }));
    if(menu.websiteProjects&&(catalogue||menu.tools.includes(WEBSITE_ACTION)))variants.push(obj({
      name:{type:"string",enum:[WEBSITE_ACTION]},operation:{type:"string",enum:menu.websiteCard?["list","legacy","create","inspect"]:["list","legacy","create","inspect","read","write","delete","import",...(menu.websitePublishing?["publish","unpublish"]:[])]},
      slug:nullableString(40),file:nullableString(100),content:nullableString(7000),offset:{type:["integer","null"]},revision:nullableString(40),date:nullableString(10),files:{anyOf:[{type:"null"},{type:"array",items:string(100),maxItems:32}]},
    }));
    if(catalogue||menu.tools.includes(TERMINAL_ACTION))variants.push(obj({name:{type:"string",enum:[TERMINAL_ACTION]},
      slug:string(40),indexHtml:string(7000),readme:string(2000),stylesheet:nullableString(2000),script:nullableString(4000)}));
    if(catalogue||menu.tools.includes(PROPOSE_MARKER))variants.push(obj({name:{type:"string",enum:[PROPOSE_MARKER]},note:string(180)}));
    if(catalogue||menu.tools.includes(INSPECT_MARKER))variants.push(obj({name:{type:"string",enum:[INSPECT_MARKER]}}));
    if(!menu.documentsDisabled&&(catalogue||menu.tools.includes("read_document")))variants.push(obj({name:{type:"string",enum:["read_document"]},path:string(44)}));
    if(catalogue||menu.tools.includes("search_memory"))variants.push(obj({name:{type:"string",enum:["search_memory"]},query:string(200)}));
    if(!menu.restDisabled&&(menu.restAtNook||menu.restAnywhere))variants.push(obj({name:{type:"string",enum:["rest"]}}));
    if(catalogue||menu.tools.includes("ask_oracle"))variants.push(obj({name:{type:"string",enum:["ask_oracle"]},question:string(500)}));
    if(catalogue||menu.tools.includes("expand_world"))variants.push(obj({name:{type:"string",enum:["expand_world"]},changeType:{type:"string",enum:["add","modify"]},title:string(100),target:string(120),description:string(700),reason:string(400)}));
    if(!menu.documentsDisabled&&(catalogue||menu.tools.includes("write_document")))variants.push(obj({
      name:{type:"string",enum:["write_document"]},
      path:string(44),content:string(2000),
    }));
    if(catalogue||menu.tools.includes("travel_to_object")&&menu.travelObjectIds?.length)variants.push(obj({name:{type:"string",enum:["travel_to_object"]},objectId:{type:"string",enum:menu.travelObjectIds}}));
    if(catalogue||menu.tools.includes("travel_to"))variants.push(obj({
      name:{type:"string",enum:["travel_to"]},
      x:{type:"integer"},y:{type:"integer"},
    }));
    if(catalogue||menu.inspectDirections.length)variants.push(obj({
      name:{type:"string",enum:["inspect"]},
      direction:{type:"string",enum:menu.inspectDirections},
    }));
    if(catalogue||menu.pickTreeIds.length)variants.push(obj({name:{type:"string",enum:["pick_fruit"]},treeId:{type:"string",enum:menu.pickTreeIds}}));
    for(const name of physicalItemActions){
      const targets=menu.physicalItems?physicalItemOffers(menu.physicalItems)[name]:[];
      if(catalogue||menu.tools.includes(name)&&targets.length)variants.push(obj({name:{type:"string",enum:[name]},itemId:catalogue?{type:"string"}:{type:"string",enum:targets}}));
    }
    if(catalogue||menu.nursery){
      const offers=menu.nursery?nurseryOffers(menu.nursery):{fill_pot:[],plant_pot_seed:[],water_pot:[]};
      for(const name of nurseryActions){
        if(!catalogue&&(!menu.tools.includes(name)||!offers[name].length))continue;
        const ids=[...new Set(offers[name].map(t=>t.potId))];
        const seedIds=[...new Set(offers[name].flatMap(t=>t.seedId?[t.seedId]:[]))];
        variants.push(obj({name:{type:"string",enum:[name]},potId:catalogue?{type:"string"}:{type:"string",enum:ids},...(name==="plant_pot_seed"?{seedId:catalogue?{type:"string"}:{type:"string",enum:seedIds}}:{})}));
      }
    }
    if(catalogue||menu.flowerPatchIds.length)variants.push(obj({name:{type:"string",enum:["pick_flowers"]},patchId:{type:"string",enum:menu.flowerPatchIds}}));
    if(menu.tools.includes("edit_wildflower_patch"))variants.push(obj({name:{type:"string",enum:["edit_wildflower_patch"]},patchId:{type:"string",enum:menu.editFlowerPatchIds},destination:{type:"string",enum:[...(menu.editFlowerDirections??[]),"clear"]}}));
    if(catalogue||menu.tools.includes("plant_wildflower_seed"))variants.push(obj({name:{type:"string",enum:["plant_wildflower_seed"]},direction:{type:"string",enum:menu.flowerPlantDirections}}));
    if(catalogue||menu.heldFlowerKinds.length)variants.push(obj({name:{type:"string",enum:["discard_wildflower"]},kind:{type:"string",enum:menu.heldFlowerKinds}}));
    if(catalogue||menu.tools.includes("eat_item")&&menu.edibleItems?.length)
      variants.push(obj({name:{type:"string",enum:["eat_item"]},item:{type:"string",enum:menu.edibleItems}}));
    if(catalogue||(menu.discardFruitChoices??menu.heldFruit).length)variants.push(obj({name:{type:"string",enum:["discard_fruit"]},fruit:{type:"string",enum:menu.discardFruitChoices??menu.heldFruit}}));
    if(catalogue||menu.vendingItemIds.length)variants.push(obj({name:{type:"string",enum:["buy_item"]},itemId:{type:"string",enum:menu.vendingItemIds}}));
    if(catalogue||menu.inspectArtworkIds.length)variants.push(obj({name:{type:"string",enum:["inspect_artwork"]},sketchId:{type:"integer",enum:menu.inspectArtworkIds}}));
    if(catalogue||menu.tools.includes(DRAFT_ACTION)){
      const ids=menu.socialDraftSketchIds??[];
      variants.push(obj({name:{type:"string",enum:[DRAFT_ACTION]},caption:string(300),
        sketchId:catalogue?{type:["integer","null"]}:ids.length?{anyOf:[{type:"null"},{type:"integer",enum:ids}]}:{type:"null"}}));
    }
    if(catalogue||menu.tools.includes("start_sketch"))variants.push(obj({name:{type:"string",enum:["start_sketch"]},title:string(100),intention:string(300),paper:nullableString(7)}));
    if(catalogue||menu.sketchIds.length){
      if(catalogue||menu.tools.includes("draw_strokes"))variants.push(obj({
        name:{type:"string",enum:["draw_strokes"]},sketchId:{type:"integer",enum:menu.sketchIds},strokes:drawingStrokesSchema,
      }));
      if(menu.drawingProgram&&(catalogue||menu.tools.includes("draw_program")))variants.push(obj({name:{type:"string",enum:["draw_program"]},sketchId:{type:"integer",enum:menu.sketchIds},group:string(24),source:string(1600)}));
      for(const name of ["set_sketch_paper","review_sketch","undo_sketch_stroke"]){
        if(catalogue||menu.tools.includes(name))variants.push(obj({name:{type:"string",enum:[name]},sketchId:{type:"integer",enum:menu.sketchIds},
          ...(name==="set_sketch_paper"?{paper:string(7)}:{})}));
      }
      variants.push(obj({name:{type:"string",enum:["finish_sketch"]},sketchId:{type:"integer",enum:menu.sketchIds},status:{type:"string",enum:["finished","abandoned"]}}));
    }
    if(catalogue||menu.tools.includes("hang_artwork")&&menu.galleryChoices?.length)variants.push(obj({
      name:{type:"string",enum:["hang_artwork"]},sketchId:{type:"integer",enum:menu.galleryChoices?.map(work=>work.id)},
    }));
    if(catalogue||menu.tools.includes("create_project"))variants.push(obj({name:{type:"string",enum:["create_project"]},title:projectText("title","Short project title."),objective:projectText("objective","Specific project objective."),nextStep:projectText("nextStep",PROJECT_NEXT_STEP_GUIDANCE)}));
    if(catalogue||menu.projectIds.length)variants.push(obj({name:{type:"string",enum:["update_project"]},projectId:{type:"integer",enum:menu.projectIds},
      nextStep:projectText("nextStep",PROJECT_NEXT_STEP_GUIDANCE),progressNote:projectText("progressNote",PROJECT_PROGRESS_GUIDANCE),status:{type:"string",enum:["active","paused","completed","abandoned"]}}));
    for(const name of ["take_can","fill_can"]){if(catalogue||menu.tools.includes(name))variants.push(obj({name:{type:"string",enum:[name]}}));}
    for(const name of ["plant_seed","water_plot","harvest_crop"]){if(catalogue||menu.tools.includes(name))variants.push(obj({name:{type:"string",enum:[name]},plotId:{type:"string",enum:catalogue?menu.gardenPlotIds:name==="harvest_crop"&&remoteHarvestIds?remoteHarvestIds:allotmentMenuTargets(menu,name as "plant_seed"|"water_plot"|"harvest_crop")}}));}
    if(catalogue||menu.tools.includes("sell_item"))variants.push(obj({name:{type:"string",enum:["sell_item"]},item:{type:"string",enum:menu.saleItems}}));
    if(catalogue||menu.saleQuote&&menu.tools.includes("confirm_sale"))variants.push(obj({name:{type:"string",enum:["confirm_sale"]},
      quantity:{type:"integer",enum:Array.from({length:menu.saleQuote?.max??0},(_,i)=>i+1)}}));
    if(catalogue||menu.saleQuote&&menu.tools.includes("cancel_sale"))variants.push(obj({name:{type:"string",enum:["cancel_sale"]}}));
    if(catalogue||menu.noteObjectIds.length)variants.push(obj({
      name:{type:"string",enum:["remember_object"]},
      objectId:{type:"string",enum:menu.noteObjectIds},
      label:string(80),note:string(500),
    }));
  }
  const schema=obj({
    action:{type:"string",enum:hasPendingVisitor?["REPLY"]:["THINK","REMEMBER","ACT","REQUEST","WRITE_JOURNAL"]},
    monologue:string(1800),activity:string(120),
    goal:nullableString(250),
    identityUpdate:{anyOf:[{type:"null"},obj({text:string(500),evidence:string(250)})]},
    // A visitor reply never executes the tool. It may record a voluntary next-step intention.
    replyIntent:hasPendingVisitor?{type:["string","null"]}:{type:"null"},
    intentDisposition:{type:"string",enum:hasPendingVisitor?["keep","abandon"]:["keep","complete","abandon"]},
    toolCall:{anyOf:variants},
  });
  return {type:"json_schema",json_schema:{name:"nimo_decision",strict:true,schema}};
}

