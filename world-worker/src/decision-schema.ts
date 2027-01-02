import {validPhysicalItemId} from "../../shared/world-model/physical-items";
import {programInput} from "./decision/drawing-program";
import {PROJECT_TEXT_LIMITS} from "./projects";
import {DecisionValidationError} from "./decision/decision-failure";
import {validateCreatedTool,type ManageTool,type RunTool} from "./created-tools";
import {isConsumable,type EdibleItem} from "./food";
import {markerNote} from "./world/discovery-marker";
import { LIVE_GARDEN_RULES } from "./world/live-garden-rules";
import {isAllotmentSeed,type AllotmentSeed} from "../../shared/world-model/allotment-crops";
import {vendingItem,type VendingItemId} from "./vending";
import type {PatchEditDestination} from "./wildflowers";
// Validate the model's public decision contract before any tool can run.
// Only narrow, unambiguous compatibility repairs are allowed.
import {WEBSITE_ACTION,TERMINAL_ACTION,DRAFT_ACTION,PROPOSE_MARKER,INSPECT_MARKER} from "./action-menu";
import {validateWebsiteAction,type WebsiteAction} from "./website-projects";
import {validateTerminalProject,type TerminalProject} from "./terminal";
import {socialDraftInput} from "./social-drafts";
import type {SketchStroke} from "./sketchbook";
import {prepareDrawingStrokes} from "./decision/drawing-strokes";
import { WORLD_SIZE,objectById } from "../../shared/world-model/world-map";
import {isSaleableItem,type SaleableItem} from "../../shared/world-model/item-registry";

export type DecisionAction = "OBSERVE" | "THINK" | "REMEMBER" | "ACT" | "REQUEST" | "REPLY" | "WRITE_JOURNAL";
export type DecisionTool =
  | ManageTool | RunTool | WebsiteAction
  | ({name:typeof TERMINAL_ACTION}&TerminalProject)
  | {name:typeof PROPOSE_MARKER;note:string}
  | {name:typeof INSPECT_MARKER}
  | {name:typeof DRAFT_ACTION;text:string;sketchId:number|null}
  | {name:"read_document";path:string}
  | {name:"search_memory";query:string}
  | { name:"start_sketch";title:string;intention:string;paper?:string }
  | { name:"draw_program";sketchId:number;group:string;source:string }
  | { name:"draw_strokes";sketchId:number;strokes:SketchStroke[]; recovery?:{corrected:number;skipped:number} }
  | { name:"finish_sketch";sketchId:number;status:"finished"|"abandoned" }
  | { name:"set_sketch_paper";sketchId:number;paper:string }
  | { name:"review_sketch"|"undo_sketch_stroke"|"hang_artwork";sketchId:number }
  | { name:"inspect_artwork";sketchId:number }
  | { name: "expand_world";changeType:"add"|"modify";title:string;target:string;description:string;reason:string }
  | { name: "ask_oracle";question:string }
  | { name: "write_document"; path: string; content: string }
  | { name: "travel_to_object"; objectId:string }
  | { name: "travel_to"; x: number; y: number }
  | { name: "inspect"; direction: "north" | "south" | "east" | "west" }
  | { name: "remember_object"; objectId: string; label: string; note: string }
  | { name: "pick_fruit"; treeId: string }
  | { name:"drop_item"|"pick_up_item";itemId:string }
  | { name:"fill_pot"|"water_pot";potId:string }
  | { name:"plant_pot_seed";potId:string;seedId:string }
  | { name: "rest" }
  | { name: "pick_flowers"; patchId:string }
  | { name: "edit_wildflower_patch"; patchId:string; destination:PatchEditDestination }
  | { name: "plant_wildflower_seed"; direction:"north"|"south"|"east"|"west" }
  | { name: "discard_wildflower"; kind:"wildflower"|"flower_seed" }
  | { name: "eat_item"; item: EdibleItem }
  | { name: "eat_fruit"; fruit: "amber"|"blue"|"red" }
  | { name: "discard_fruit"; fruit: "amber"|"blue"|"red" }
  | { name: "buy_item"; itemId: VendingItemId|"trowel"|"plant_pot" }
  | { name: "create_project"; title:string; objective:string; nextStep:string }
  | { name: "update_project"; projectId:number; nextStep:string; progressNote:string; status:"active"|"paused"|"completed"|"abandoned" }
  | { name:"take_can"|"fill_can" }
  | { name:"plant_seed"; plotId:string; seed?:AllotmentSeed }
  | { name:"water_plot"|"harvest_crop"; plotId:string }
  | { name:"sell_item"; item:SaleableItem }
  | { name:"confirm_sale"; quantity:number }
  | { name:"cancel_sale" }
  | { name:"cancel_action_resolution"; reason:"cancelled"|"unavailable" };
export type Decision = {
  action: DecisionAction;
  monologue: string;
  activity: string;
  goal: string | null;
  identityUpdate?: { text: string; evidence: string } | null;
  toolCall: DecisionTool | null;
  replyIntent: string | null; // Proposed action Nimo explicitly accepts in a visitor reply.
  intentDisposition: "keep" | "complete" | "abandon";
};

const ACTIONS: readonly string[] = ["OBSERVE", "THINK", "REMEMBER", "ACT", "REQUEST", "REPLY", "WRITE_JOURNAL"];
const TOOLS: readonly string[] = ["manage_tool","run_tool",WEBSITE_ACTION,TERMINAL_ACTION,DRAFT_ACTION,PROPOSE_MARKER,INSPECT_MARKER,"read_document","search_memory","write_document", "travel_to", "travel_to_object", "inspect", "remember_object","pick_fruit","drop_item","pick_up_item","fill_pot","plant_pot_seed","water_pot","rest","pick_flowers","edit_wildflower_patch","plant_wildflower_seed","discard_wildflower","eat_item","eat_fruit","discard_fruit","buy_item","create_project","update_project","take_can","fill_can","plant_seed","water_plot","harvest_crop","sell_item","confirm_sale","cancel_sale","start_sketch","draw_strokes","draw_program","finish_sketch","set_sketch_paper","review_sketch","undo_sketch_stroke","hang_artwork","inspect_artwork","ask_oracle","expand_world"];
const DIRECTIONS: readonly string[] = ["north", "south", "east", "west"];
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const string = (v: unknown, maximum: number): v is string =>
  typeof v === "string" && v.length <= maximum;

export function validateDecision(input: unknown, hasPendingVisitor: boolean): Decision {
  // These messages are fixed validator constraints, never model-supplied text.
  function fail(reason: string): never { throw new DecisionValidationError(reason); }
  if (!object(input)) fail("expected JSON object");
  const d = input as Record<string, unknown>;

  if (!string(d.monologue, 1800) || !d.monologue.trim())
    fail("monologue must be nonempty and at most 1800 characters");
  if (!string(d.activity, 120)) fail("activity must be a string up to 120 characters");
  if (d.goal !== undefined && d.goal !== null && !string(d.goal, 250))
    fail("goal must be string (max 250), null or omitted");

  const proposed = typeof d.action === "string" ? d.action.trim() : "";
  let action = proposed.toUpperCase();
  const tool = d.toolCall ?? null;

  // The model sometimes puts the tool name in action rather than ACT.
  // Repair only when the names match exactly; validate the actual tool below.
  if (object(tool) && TOOLS.includes(proposed) && tool.name === proposed) action = "ACT";
  // REMEMBER naturally describes storing an object note, even though the
  // executable tool protocol calls the enclosing action ACT.
  if (!hasPendingVisitor && action === "REMEMBER" && object(tool) &&
      tool.name === "remember_object") action = "ACT";

  // Preserve old THINK-based visitor replies. They are never executable tools.
  if (hasPendingVisitor && action === "THINK" && tool === null) action = "REPLY";

  // When there is no waiting visitor, unsolicited REPLY becomes a journal
  // thought, never an acknowledgement of a nonexistent visitor message.
  if (!hasPendingVisitor && action === "REPLY" && tool === null) action = "THINK";

  if (!ACTIONS.includes(action)) fail("unsupported action");

  if (hasPendingVisitor && action !== "REPLY")
    fail("pending visitor message requires REPLY without a tool");
  if (action === "REPLY" && tool !== null)
    fail("REPLY cannot execute tools");
  if (action === "ACT" && tool === null)
    fail("ACT requires a toolCall");
  if (action !== "ACT" && tool !== null)
    fail("only ACT can execute tools");

  let toolCall: DecisionTool | null = null;
  if (tool !== null) {
    if (!object(tool) || typeof tool.name !== "string") fail("invalid toolCall");
    if(tool.name==="manage_tool"||tool.name==="run_tool"){
      toolCall=validateCreatedTool(tool);
    } else if(tool.name==="read_document"){
      if(!string(tool.path,44)||!/^[a-z0-9][a-z0-9_-]{0,39}\.txt$/.test(tool.path))fail("Invalid document path");
      toolCall={name:"read_document",path:tool.path};
    } else if(tool.name==="search_memory"){
      if(!string(tool.query,200)||!tool.query.trim())fail("Invalid search query");
      toolCall={name:"search_memory",query:tool.query.trim()};
    } else if (tool.name === "expand_world") {
      if(!["add","modify"].includes(String(tool.changeType))||!string(tool.title,100)||!tool.title.trim()||!string(tool.target,120)||!tool.target.trim()||!string(tool.description,700)||!tool.description.trim()||!string(tool.reason,400)||!tool.reason.trim())fail("Invalid world expansion proposal");
      toolCall={name:"expand_world",changeType:tool.changeType as "add"|"modify",title:tool.title.trim(),target:tool.target.trim(),description:tool.description.trim(),reason:tool.reason.trim()};
    } else if (tool.name === "ask_oracle") {
      if(!string(tool.question,500)||!tool.question.trim())fail("Oracle question must be 1–500 characters");
      toolCall={name:"ask_oracle",question:tool.question.trim()};
    } else if (tool.name === "write_document") {
      if (!string(tool.path, 44) || !/^[a-z0-9][a-z0-9_-]{0,39}\.txt$/.test(tool.path))
        fail("write_document requires a safe lowercase .txt filename");
      if (!string(tool.content, 2000))
        fail("write_document content must be a string up to 2000 characters");
      toolCall = { name: "write_document", path: tool.path, content: tool.content };
    } else if (tool.name === "inspect") {
      if (!DIRECTIONS.includes(String(tool.direction)))
        fail("inspect direction must be north/south/east/west");
      toolCall = { name: "inspect", direction: tool.direction as "north" | "south" | "east" | "west" };
    } else if (tool.name === "remember_object") {
      if (!string(tool.objectId, 80) || !objectById(tool.objectId) ||
          !string(tool.label, 80) || !string(tool.note, 500) ||
          (!tool.label.trim() && !tool.note.trim()))
        fail("remember_object requires an object ID, a label (max 80) or note (max 500)");
      toolCall = {name:"remember_object",objectId:tool.objectId,label:tool.label,note:tool.note};
    } else if (tool.name === "pick_fruit") {
      if (!string(tool.treeId,40) || !/^tree_\d{3}$/.test(tool.treeId))fail("Invalid fruit tree ID");
      toolCall={name:"pick_fruit",treeId:tool.treeId};
    } else if(tool.name==="drop_item"||tool.name==="pick_up_item"){
      if(!validPhysicalItemId(tool.itemId))fail("Invalid physical item ID");
      toolCall={name:tool.name,itemId:tool.itemId};
    } else if(tool.name==="fill_pot"||tool.name==="plant_pot_seed"||tool.name==="water_pot"){
      if(!validPhysicalItemId(tool.potId)||!tool.potId.startsWith("g:"))fail("Invalid pot ID");
      if(tool.name==="plant_pot_seed"){
        if(!validPhysicalItemId(tool.seedId)||!tool.seedId.startsWith("g:"))fail("Invalid seed ID");
        toolCall={name:tool.name,potId:tool.potId,seedId:tool.seedId};
      }else toolCall={name:tool.name,potId:tool.potId};
    } else if (tool.name === "rest") {
      toolCall={name:"rest"};
    } else if (tool.name === "pick_flowers") {
      if(!string(tool.patchId,40)||!/^wildflowers_[a-z0-9_]+$/.test(tool.patchId))
        fail("Invalid wildflower patch ID");
      toolCall={name:"pick_flowers",patchId:tool.patchId};
    } else if (tool.name === "edit_wildflower_patch") {
      if(!string(tool.patchId,40)||!/^wildflowers_[a-z0-9_]+$/.test(tool.patchId)||![...DIRECTIONS,"clear"].includes(String(tool.destination)))fail("Invalid patch edit");
      toolCall={name:"edit_wildflower_patch",patchId:tool.patchId,destination:tool.destination as PatchEditDestination};
    } else if (tool.name === "plant_wildflower_seed") {
      if(!DIRECTIONS.includes(String(tool.direction)))fail("Planting requires a cardinal direction");
      toolCall={name:"plant_wildflower_seed",direction:tool.direction as "north"|"south"|"east"|"west"};
    } else if (tool.name === "discard_wildflower") {
      if(!["wildflower","flower_seed"].includes(String(tool.kind)))fail("Invalid flower item");
      toolCall={name:"discard_wildflower",kind:tool.kind as "wildflower"|"flower_seed"};
    } else if(tool.name==="eat_item"){
      if(!isConsumable(tool.item))fail("Invalid food");
      toolCall={name:"eat_item",item:tool.item};
    } else if (tool.name === "eat_fruit" || tool.name === "discard_fruit") {
      if (!["amber","blue","red"].includes(String(tool.fruit)))fail("Invalid fruit type");
      toolCall={name:tool.name,fruit:tool.fruit as "amber"|"blue"|"red"};
    } else if (tool.name === PROPOSE_MARKER) {
      toolCall={name:PROPOSE_MARKER,note:markerNote(tool.note)};
    } else if(tool.name===INSPECT_MARKER){
      toolCall={name:INSPECT_MARKER};
    } else if(tool.name===WEBSITE_ACTION){
      toolCall=validateWebsiteAction(tool);
    } else if(tool.name===TERMINAL_ACTION){
      toolCall={name:TERMINAL_ACTION,...validateTerminalProject(tool)};
    } else if (tool.name === DRAFT_ACTION) {
      toolCall={name:DRAFT_ACTION,...socialDraftInput(tool.caption,tool.sketchId)};
    } else if (tool.name === "start_sketch") {
      if(!string(tool.title,100)||!tool.title.trim()||!string(tool.intention,300)||!tool.intention.trim())fail("Invalid sketch intention");
      const paper=tool.paper;
      if(paper!=null&&(typeof paper!=="string"||!/^#[0-9a-f]{6}$/i.test(paper)))fail("Invalid paper colour");
      toolCall={name:"start_sketch",title:tool.title,intention:tool.intention,...(typeof paper==="string"?{paper}:{})};
    } else if(tool.name==="draw_program"){
      if(!Number.isSafeInteger(tool.sketchId)||(tool.sketchId as number)<1)fail("Invalid sketch ID");
      toolCall={name:"draw_program",sketchId:tool.sketchId as number,...programInput(tool.group,tool.source)};
    } else if (tool.name === "draw_strokes") {
      if(!Number.isSafeInteger(tool.sketchId)||(tool.sketchId as number)<1)fail("Invalid sketch ID");
      // Validation is repeated by the storage boundary before any database mutation.
      const {strokes,corrected,skipped}=prepareDrawingStrokes(tool.strokes);
      toolCall={name:"draw_strokes",sketchId:tool.sketchId as number,strokes,
        ...((corrected||skipped)?{recovery:{corrected,skipped}}:{})};
    } else if(tool.name==="review_sketch"||tool.name==="undo_sketch_stroke"||tool.name==="hang_artwork"){
      if(!Number.isSafeInteger(tool.sketchId)||(tool.sketchId as number)<1)fail("Invalid artwork ID");
      toolCall={name:tool.name,sketchId:tool.sketchId as number};
    } else if(tool.name==="set_sketch_paper"){
      if(!Number.isSafeInteger(tool.sketchId)||(tool.sketchId as number)<1||typeof tool.paper!=="string"||!/^#[0-9a-f]{6}$/i.test(tool.paper))fail("Invalid sketch paper");
      toolCall={name:"set_sketch_paper",sketchId:tool.sketchId as number,paper:tool.paper};
    } else if (tool.name === "inspect_artwork") {
      if(!Number.isSafeInteger(tool.sketchId)||(tool.sketchId as number)<1)fail("Invalid artwork inspection ID");
      toolCall={name:"inspect_artwork",sketchId:tool.sketchId as number};
    } else if (tool.name === "finish_sketch") {
      if(!Number.isSafeInteger(tool.sketchId)||(tool.sketchId as number)<1||!["finished","abandoned"].includes(String(tool.status)))fail("Invalid finish sketch action");
      toolCall={name:"finish_sketch",sketchId:tool.sketchId as number,status:tool.status as "finished"|"abandoned"};
    } else if (tool.name === "create_project") {
      if(!string(tool.title,PROJECT_TEXT_LIMITS.title)||!tool.title.trim()||!string(tool.objective,PROJECT_TEXT_LIMITS.objective)||!tool.objective.trim()||
        !string(tool.nextStep,PROJECT_TEXT_LIMITS.nextStep)||!tool.nextStep.trim())fail("Invalid new project");
      toolCall={name:"create_project",title:tool.title,objective:tool.objective,nextStep:tool.nextStep};
    } else if (tool.name === "update_project") {
      if(!Number.isSafeInteger(tool.projectId)||(tool.projectId as number)<1)fail("Project update requires a positive integer project ID.");
      if(!string(tool.nextStep,PROJECT_TEXT_LIMITS.nextStep))fail(`Project nextStep must be a string of at most ${PROJECT_TEXT_LIMITS.nextStep} characters.`);
      if(!string(tool.progressNote,PROJECT_TEXT_LIMITS.progressNote))fail(`Project progressNote must be a string of at most ${PROJECT_TEXT_LIMITS.progressNote} characters.`);
      if(!["active","paused","completed","abandoned"].includes(String(tool.status)))fail("Project status must be active, paused, completed or abandoned.");
      toolCall={name:"update_project",projectId:tool.projectId as number,nextStep:tool.nextStep,progressNote:tool.progressNote,status:tool.status as "active"|"paused"|"completed"|"abandoned"};
    } else if (tool.name === "buy_item") {
      const item=typeof tool.itemId==="string"?vendingItem(tool.itemId):undefined;
      if(!item&&tool.itemId!=="trowel"&&tool.itemId!=="plant_pot")fail("Unknown vending item");
      toolCall={name:"buy_item",itemId:item?.id??(tool.itemId as "trowel"|"plant_pot")};
    } else if (tool.name === "take_can" || tool.name === "fill_can") {
      toolCall={name:tool.name};
    } else if (tool.name === "plant_seed" || tool.name === "water_plot" || tool.name === "harvest_crop") {
      if(!string(tool.plotId,20)||objectById(tool.plotId)?.kind!=="plot")fail("Unknown garden plot");
      if(tool.name==="plant_seed"&&tool.seed!==undefined){
        if(typeof tool.seed!=="string"||!isAllotmentSeed(tool.seed))fail("Unknown allotment seed");
        toolCall={name:"plant_seed",plotId:tool.plotId,seed:tool.seed};
      } else toolCall={name:tool.name,plotId:tool.plotId};
    } else if (tool.name === "cancel_sale") {
      toolCall={name:"cancel_sale"};
    } else if (tool.name === "confirm_sale") {
      if(typeof tool.quantity!=="number"||!Number.isInteger(tool.quantity)||tool.quantity<1||tool.quantity>LIVE_GARDEN_RULES.inventoryCapacity)fail("Invalid sale quantity");
      toolCall={name:"confirm_sale",quantity:tool.quantity};
    } else if (tool.name === "sell_item") {
      if(typeof tool.item!=="string"||!isSaleableItem(tool.item))fail("Unknown sale item");
      toolCall={name:"sell_item",item:tool.item as SaleableItem};
    } else if (tool.name === "travel_to_object") {
      if(!string(tool.objectId,100)||!tool.objectId.trim())fail("Object ID required");
      toolCall={name:"travel_to_object",objectId:tool.objectId};
    } else if (tool.name === "travel_to") {
      if (!Number.isInteger(tool.x) || !Number.isInteger(tool.y) ||
          (tool.x as number) < 1 || (tool.x as number) > WORLD_SIZE ||
          (tool.y as number) < 1 || (tool.y as number) > WORLD_SIZE)
        fail("travel_to requires one-based integer x,y in 1–${WORLD_SIZE}");
      toolCall = { name: "travel_to", x: tool.x as number, y: tool.y as number };
    } else fail("unknown tool name");
  }

  let identityUpdate: Decision["identityUpdate"] = null;
  if (d.identityUpdate !== undefined && d.identityUpdate !== null) {
    if (!object(d.identityUpdate) || !string(d.identityUpdate.text, 500) ||
        !string(d.identityUpdate.evidence, 250))
      fail("identityUpdate must contain bounded text and evidence");
    identityUpdate = {text:d.identityUpdate.text, evidence:d.identityUpdate.evidence};
  }

  if (d.replyIntent !== undefined && d.replyIntent !== null &&
      (!hasPendingVisitor || !string(d.replyIntent, 250) || !d.replyIntent.trim()))
    fail("replyIntent must be a nonempty 250-character string during REPLY, or null");
  if (d.intentDisposition !== undefined && !["keep","complete","abandon"].includes(String(d.intentDisposition)))
    fail("intentDisposition must be keep, complete or abandon");
  if (hasPendingVisitor && d.intentDisposition === "complete")
    fail("REPLY cannot mark a previous intention completed");
  return {
    action: action as DecisionAction,
    monologue: d.monologue as string,
    activity: d.activity as string,
    goal: d.goal === undefined ? null : d.goal as string | null,
    identityUpdate, toolCall,
    replyIntent: typeof d.replyIntent === "string" ? d.replyIntent.trim() : null,
    intentDisposition: (d.intentDisposition ?? "keep") as "keep"|"complete"|"abandon",
  };
}

