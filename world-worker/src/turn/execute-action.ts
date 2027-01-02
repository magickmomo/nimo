import {buyPlantPot,operateNursery} from "../plant-containers";
import {nurseryBlocker} from "../decision/nursery-capabilities";
import {transferPhysicalItem} from "../physical-items";
import {physicalItemBlocker} from "../decision/physical-item-capabilities";
import {utilitySaveGuidance} from "../decision/utility-capabilities";
import {allotmentMenuTargets} from "../decision/allotment-capabilities";
import {ProgramError} from "../decision/drawing-program";
import {documentsEnabled,documentAction} from "../workspace/document-policy";
import {gardenSnapshot} from "../garden";
import {operateUtility,requestUtilityTest,type WorldApiSnapshot} from "../created-tools";
import {isByTerminal as isByUtilityTerminal} from "../../../shared/world-model/terminal";
import {ActionBlocked,discardActionOutcome,mealActionOutcome,type ActionOutcome} from "./action-outcome";
import {restAtGardenNook,RESTED_EVENT} from "./bench-rest";
import {energyEnabled,isWellRested,WELL_RESTED_MESSAGE} from "./rest-energy";
import {websiteLifecycleEnabled,type WebsiteReceipt} from "../website-lifecycle";
import {executeWebsite,saveManagedWebsite,WebsiteAlreadyExists} from "../website-projects";
import {assertWebsiteStep,knownWebsite,websiteInteraction} from "../website-interaction";
import {saveTerminalProject} from "../terminal";
import {proposeMarker,inspectMarker} from "../world/discovery-marker";
import {resolveAction,type PendingActionResolution} from "../decision/action-resolution";
import {isAllotmentSeed,type AllotmentSeed} from "../../../shared/world-model/allotment-crops";
import {itemDefinition} from "../../../shared/world-model/item-registry";
import {effectFromExperience,observedPosition,type ObservableEffect} from "./observable-effects";
import { describeMeal, eligibleEvent, inspectAndRemember, saveObjectNote, searchHistoricalMemory, type VerifiedOutcome } from "../memory";
import type { ModelDecision } from "../decision/decide";
import { resolveCoordinateTravel, objectTravelDestination, JourneyError, type NavigationPerception } from "../navigation";
import { isFruit, inspectFruit, pickFruit, eatItem, discardFruit, type foodView } from "../food";
import { REWARD_POINTS, inspectScore, recordReward } from "../rewards";
import { inspectVending, attemptPurchase, buyMiningHelmet, type vendingSnapshot } from "../vending";
import { verifiedActivityEvidence, type NoveltyEvidence } from "../curiosity";
import { askOracle, recentOracle } from "../oracle";
import { takeCan, fillCan, plantSeed, waterPlot, harvestCropResult, sellItem, buySeedsResult,buyTrowel, nearObject, type SaleQuote } from "../garden";
import { pickFlowers, plantFlowerSeed, discardWildflower, editWildflowerPatch } from "../wildflowers";
import { recordCreatorRequest } from "../creator-requests";
import { createProject, updateProject,type Project } from "../projects";
import {authoredProfile} from "../memory/website-artifacts";
import { buySketchbookResult, beginSketchResult, drawProgram, drawStrokes, closeSketch, setSketchPaper, reviewSketch, undoSketchStroke } from "../sketchbook";
import {setGalleryArtwork} from "../gallery-wall";
import { inspectArtwork } from "../artwork-inspection";
import { startTrace, finishTrace, traced } from "../action-trace";
import { beginJourney, advanceJourney } from "../journeys";
import { destination, objectAt, displayPoint, type Point, type Direction } from "../../../shared/world-model/world-map";
import { writeDocument, type DocumentRow } from "../workspace/documents";
import { getPosition } from "../world/position";
import type { WorldState } from "../world/read-world";
import { WEBSITE_ACTION,TERMINAL_ACTION,DRAFT_ACTION, PROPOSE_MARKER, INSPECT_MARKER, type ActionMenu } from "../action-menu";
import {saveSocialDraft} from "../social-drafts";
import type { Env } from "../bindings";
import { log } from "../journal/write-event";

async function inspectObject(db: D1Database, direction: Direction) {
  const from = await getPosition(db);
  const at = destination(from, direction);
  const object = objectAt(at);
  if (!object) throw new Error(`No inspectable object directly ${direction}`);
  if(object.kind==="plot"){
    const garden=await gardenSnapshot(db);
    const plot=garden.plots.find(p=>p.id===object.id);
    if(plot)return inspectAndRemember(db,object,{plotStage:plot.stage,crop:plot.planted_at===null?null:plot.crop??"turnip",
      growthStage:plot.growthStage});
  }
  return inspectAndRemember(db, object);
}

type ActionInputs = {
  d: ModelDecision;
  state: WorldState;
  position: Point;
  perception: NavigationPerception;
  menu: ActionMenu;
  food: Awaited<ReturnType<typeof foodView>>;
  vending: Awaited<ReturnType<typeof vendingSnapshot>>;
  rate: number;
  freeOracle: boolean;
  now: Date;
  decisionKey: string;
  pickedFruitToEat?:number;
  utilitySnapshot?:WorldApiSnapshot;
  projects?:readonly Project[];
  hourlyGoal?:string;
};

export async function executeAction(env: Env, {
  d,state,position,perception,menu,food,vending,rate,freeOracle,now,decisionKey,pickedFruitToEat,utilitySnapshot,projects=[],hourlyGoal,
}: ActionInputs) {
  // Tool execution is authoritative; journal records verified results, never claims.
  let newSaleQuote:SaleQuote|undefined;
  let newActionResolution:PendingActionResolution|undefined;
  let resolvedSeed:AllotmentSeed|undefined;
  let pickedFruit:Awaited<ReturnType<typeof pickFruit>>|undefined;
  let flowerGoalTargets: string[] | undefined;
  let startedSketch: {id:number;title:string} | undefined;
  let toolOutcome: string | null = null;
  let verifiedExperience:VerifiedOutcome|null=null;
  let noveltyEvidence:NoveltyEvidence=null;
  // Unsuccessful attempts remain in the journal, but do not satisfy curiosity.
  let toolFailed=false;
  let walkedSteps=0,drawMarks=0;
  let movementEffect:ObservableEffect|undefined;
  let outcomeEventId:number|null=null;
  let toolEventId:number|null=null;
  let committedEvent:string|undefined;
  let actionOutcome:ActionOutcome|null=null;
  const recordToolEvent = async (db:D1Database, kind:string, content:string, action:string,existingId?:number) => {
    const id=existingId??await log(db,kind,content,action);
    toolEventId=id;
    committedEvent=action;
    if(existingId!==undefined||eligibleEvent({id,kind,content,action,created_at:now.toISOString()}))outcomeEventId=id;
    return id;
  };
  if (d.toolCall) {
    const call = d.toolCall;
    try {
      if(menu.websiteInteraction&&call.name!==WEBSITE_ACTION)throw Error("Close the website workspace before choosing another action");
      if(documentAction(call.name)&&(!documentsEnabled(env)||menu.documentsDisabled))throw Error("Action unavailable");
      if(call.name==="manage_tool"||call.name==="run_tool"){
        if(env.CREATED_TOOLS_DRY_RUN==="true"){
          if(!menu.utilityDryRun||call.name!=="manage_tool"||!menu.tools.includes(call.name)||!isByUtilityTerminal(position))throw Error("Utility action unavailable");
          const result=await requestUtilityTest(env.DB,call);
          toolOutcome=result.message;
          await recordToolEvent(env.DB,"tool",toolOutcome,result.event);
        }else{
          if(env.CREATED_TOOLS_ENABLED!=="true"||!env.UTILITY_LOADER||!utilitySnapshot||!menu.tools.includes(call.name)||
            (call.name==="manage_tool"&&!isByUtilityTerminal(position))||
            (call.name==="run_tool"&&!menu.createdTools?.some(t=>t.id===call.toolId&&t.registered)))throw Error("Utility action unavailable");
          toolOutcome=await operateUtility(env.DB,env.UTILITY_LOADER,call,utilitySnapshot,now);
          await recordToolEvent(env.DB,"tool",toolOutcome,"CREATED_TOOL_OK");
          const guidance=menu.utilityObservation&&utilitySaveGuidance(toolOutcome,menu.utilityObservation);
          if(guidance)toolOutcome+=" "+guidance;
        }
      } else if(call.name===WEBSITE_ACTION){
        const lifecycle=websiteLifecycleEnabled(env);
        assertWebsiteStep(lifecycle?await websiteInteraction(env,now):undefined,call,lifecycle);
        const receipts:WebsiteReceipt[]=[];
        toolOutcome=await executeWebsite(env,position,menu,call,now,r=>receipts.push(r),call.operation==="create"?authoredProfile(null,d.goal??state.currentGoal??hourlyGoal,projects):undefined);
        const receipt=receipts[0];
        await recordToolEvent(env.DB,"tool",receipt?.message??toolOutcome,receipt?.event??(call.operation==="exit"?"WEBSITE_WORKSPACE_EXITED":["browse","interact"].includes(call.operation)?"WEBSITE_BROWSER_UNCONFIRMED":websiteLifecycleEnabled(env)?"WEBSITE_INFORMATION_OK":"WEBSITE_PROJECT_OK"),receipt?.id);
      } else if(call.name===TERMINAL_ACTION){
        if(websiteLifecycleEnabled(env)){
          // An existing slug is a continuation, not a fresh save. The writer can
          // also reveal an older managed repo not yet in the local catalogue.
          let receipt:WebsiteReceipt|undefined;
          const existing=await knownWebsite(env,call.slug);
          if(!existing){
            try{receipt=await saveManagedWebsite(env,position,menu,call,now,authoredProfile(call.readme,d.goal??state.currentGoal??hourlyGoal,projects));}
            catch(error){if(!(error instanceof WebsiteAlreadyExists))throw error;}
          }
          if(receipt){
            toolOutcome="A persistent private website draft was saved. Nothing was run or published.";
            await recordToolEvent(env.DB,"tool",receipt.message,receipt.event,receipt.id);
          }else{
            await executeWebsite(env,position,menu,{name:WEBSITE_ACTION,operation:"inspect",slug:call.slug,revision:null,file:null,content:null,offset:null,date:null,files:null},now);
            toolOutcome="This website already exists. Its existing private workspace is open for continuation; no new draft was saved.";
            await recordToolEvent(env.DB,"tool",toolOutcome,"WEBSITE_WORKSPACE_OPENED");
          }
        }else{
          await saveTerminalProject(env,position,menu,call,now);
          toolOutcome="A private code draft was saved at Terminal for review. Nothing was run or published.";
          await recordToolEvent(env.DB,"tool",toolOutcome,"TERMINAL_DRAFT_SAVED");
        }
      } else if(call.name===PROPOSE_MARKER){
        if(env.DISCOVERY_MARKER_ENABLED!=="true"||!menu.tools.includes(PROPOSE_MARKER))throw Error("Marker proposal is unavailable here");
        await proposeMarker(env.DB,position,call.note,now);
        toolOutcome="Discovery marker proposed. Nothing was placed; the owner can review it in Settings.";
        await recordToolEvent(env.DB,"tool",toolOutcome,"DISCOVERY_MARKER_PROPOSED");
      } else if(call.name===INSPECT_MARKER){
        if(env.DISCOVERY_MARKER_ENABLED!=="true"||!menu.tools.includes(INSPECT_MARKER))throw Error("The marker is not within reach");
        toolOutcome=await inspectMarker(env.DB,position);
        await recordToolEvent(env.DB,"tool",toolOutcome,"DISCOVERY_MARKER_INSPECTED");
      } else if (call.name === "ask_oracle") {
        if(!menu.tools.includes("ask_oracle"))throw Error("Oracle is unavailable at this position");
        const {id,cost}=await askOracle(env.DB,position,call.question,freeOracle,env.API_BUDGET_ENABLED==="true"?env:undefined);
        toolOutcome="ORACLE QUESTION #"+id+(cost===0?" QUEUED (free): ":` QUEUED (${cost} coins paid): `)+call.question;
        await recordToolEvent(env.DB,"tool",toolOutcome,"ORACLE_ASK");
      } else if (call.name === "read_document") {
        const doc=await env.DB.prepare("SELECT path,content,revision FROM documents WHERE path=?").bind(call.path).first<DocumentRow>();
        if(!doc)throw Error("Document not found");
        toolOutcome=JSON.stringify(doc);
        await recordToolEvent(env.DB,"tool",toolOutcome,"RETRIEVAL_OK");
      } else if (call.name === "search_memory") {
        const hits=await searchHistoricalMemory(env.DB,call.query,documentsEnabled(env)&&!menu.documentsDisabled);
        toolOutcome=JSON.stringify({query:call.query,hits});
        await recordToolEvent(env.DB,"tool",toolOutcome,"RETRIEVAL_OK");
      } else if (call.name === "write_document") {
        const saved = await traced(env.DB,"write",`Write document ${call.path}`,()=>writeDocument(env.DB,call),
          result=>`Saved revision ${result.revision}`);
        toolOutcome = `WRITE OK: ${saved.path} revision ${saved.revision} (${call.content.length} chars)`;
        await recordToolEvent(env.DB, "tool", toolOutcome, "WRITE_OK");
        verifiedExperience={type:"writing",subject:saved.path,revision:saved.revision};
        noveltyEvidence=verifiedActivityEvidence(call.name,{subject:saved.path,revision:saved.revision});
        await recordReward(env.DB,decisionKey,"write_document",
          saved.revision===1?REWARD_POINTS.firstDocument:REWARD_POINTS.revisedDocument,
          `${saved.path} revision ${saved.revision}`);
      } else if (call.name === "travel_to_object") {
        if(!menu.travelObjectIds?.includes(call.objectId))throw Error("Object is not visible");
        const from=await getPosition(env.DB);
        const to=objectTravelDestination(from,call.objectId,perception);
        const moved=from.x!==to.x||from.y!==to.y;
        if(moved){
          await beginJourney(env.DB,from,to);
          const arrival=await advanceJourney(env.DB,new Date(),true);
          if(arrival.status!=="completed")throw Error("Object journey did not complete during this turn");
          walkedSteps=(arrival.route?.length??1)-1;
        }
        const effect=await observedPosition(env.DB,from,to,call.objectId);
        movementEffect=effect;
        const label=`${call.objectId} at (${effect.to.x}, ${effect.to.y})`;
        const relation=perception.wildflowers?.some(p=>p.id===call.objectId)?"at":"beside";
        toolOutcome=effect.destination==="already_there" ? `TRAVEL OK: already ${relation} ${label}; no movement.`
          : `TRAVEL OK: ${relation} ${label}; ${effect.destination==="first_visit"?"first visit to this tile":"previously visited tile"}.`;
        await recordToolEvent(env.DB,"tool",toolOutcome,"TRAVEL_OK");
      } else if (call.name === "travel_to") {
        const from = await getPosition(env.DB);
        const trace = await startTrace(env.DB,"travel",`Travel from (${displayPoint(from).x},${displayPoint(from).y}) to (${call.x},${call.y})`);
        let route: Point[], to:Point, objectId:string|null;
        try {
          ({to,objectId}=resolveCoordinateTravel(from,call.x,call.y,perception));
          route=from.x===to.x&&from.y===to.y?[from]:await beginJourney(env.DB,from,to);
        }catch(error){await finishTrace(env.DB,trace,"failed",String(error));throw error;}
        if(route.length===1){
          movementEffect=await observedPosition(env.DB,from,to,objectId??undefined);
          toolOutcome=objectId?`Already beside ${objectId}; no movement.`:`Already at (${call.x}, ${call.y}); no movement.`;
          await finishTrace(env.DB,trace,"completed","No movement needed");
          await recordToolEvent(env.DB,"tool",toolOutcome,"TRAVEL_UNCHANGED");
          // No proof of travel and no queued tail for a coordinate no-op.
          outcomeEventId=null;
        }else{
          const p=displayPoint(to);
          toolOutcome=`TRAVEL START: (${displayPoint(from).x}, ${displayPoint(from).y}) to (${p.x}, ${p.y}); ${route.length-1} steps${objectId?` (approaching ${objectId})`:""}`;
          await recordToolEvent(env.DB, "tool", toolOutcome, "TRAVEL_START");
          const arrival=await advanceJourney(env.DB,new Date(),true);
          if(arrival.status==="completed"&&arrival.position&&arrival.arrivalEventId){
            const effect=await observedPosition(env.DB,from,arrival.position,objectId??undefined);
            movementEffect=effect;
            walkedSteps=(arrival.route?.length??1)-1;
            outcomeEventId=toolEventId=arrival.arrivalEventId;
            toolOutcome=`TRAVEL OK: arrived at (${effect.to.x}, ${effect.to.y}); ${effect.destination==="first_visit"?"first visit to this tile":"previously visited tile"}.`;
          }
        }
        // Each verified waypoint will receive its own reward in advanceJourney.
        // Starting a journey does not earn points.
      } else if (call.name === "inspect") {
        const found = await traced(env.DB,"inspect",`Inspect object ${call.direction} of Nimo`,
          ()=>inspectObject(env.DB,call.direction),
          result=>`${result.objectId}: ${result.comparison}; ${result.recordedObservations} recorded observations`);
        const fruit=found.objectId.startsWith("tree_") ? await inspectFruit(env.DB,found.objectId) : null;
        const machine=found.objectId==="vending_001" ? await inspectVending(env.DB) : null;
        const oracle=found.objectId==="oracle_001" ? (await recentOracle(env.DB,1))[0] : null;
        const oracleStatus=found.objectId==="oracle_001"
          ? oracle
            ? oracle.status==="answered"||oracle.status==="unsourced"
              ? " Oracle status: answer received for question #"+oracle.id+". The answer is available through search_memory; you can read it anywhere."
              : oracle.status==="failed"
                ? " Oracle status: research failed for question #"+oracle.id+". "+(oracle.error||"No reason recorded")+"."
                : " Oracle status: "+oracle.status+" for question #"+oracle.id+". Research continues independently; you may leave and return later."
            : " Oracle status: no question submitted yet."
          : "";
        toolOutcome = `INSPECT OK: ${found.objectId}. ${found.description} Comparison: ${found.comparison}. Recorded observations: ${found.recordedObservations}.` +
          (found.properties && "growthStage" in found.properties
            ? ` Growth: ${found.properties.growthStage??"not growing"}; plot: ${found.properties.plotStage}; crop: ${found.properties.crop??"none"}.` : "") +
          (fruit ? ` Fruit: ${fruit.fruit}; available: ${fruit.stock}.` : "") +
          (machine ? ` Display: ${machine.items.map(item=>`${item.label} (${item.price} coins; ${item.available?"available":"not for sale"}) — ${item.description}`).join("; ")}. Coins: ${machine.coins}.` : "") + oracleStatus;
        await recordToolEvent(env.DB, "tool", toolOutcome, "INSPECT_OK");
        verifiedExperience={type:"inspection",subject:found.objectId,comparison:found.comparison,fruitRevealed:fruit!==null};
        noveltyEvidence=verifiedActivityEvidence(call.name,{subject:found.objectId,comparison:found.comparison,inspectionVersion:found.recordedObservations});
        await recordReward(env.DB,decisionKey,"inspect",inspectScore(found.comparison),
          `${found.objectId}: ${found.comparison}`);
      } else if (call.name === "rest") {
        if(env.REST_ACTION_ENABLED==="false")throw Error("Rest is unavailable");
        if(!menu.restAtNook&&!menu.restAnywhere)throw Error("Rest is available only beside the quiet garden nook");
        if(energyEnabled(env)&&isWellRested(state.emotions.energy)){
          toolFailed=true;
          toolOutcome=WELL_RESTED_MESSAGE;
          await recordToolEvent(env.DB,"tool",toolOutcome,"REST_BLOCKED");
        } else {
          toolOutcome=menu.restAtNook?restAtGardenNook(position):"RESTED: Paused quietly where I am.";
          await recordToolEvent(env.DB,"tool",toolOutcome,RESTED_EVENT);
        }
      } else if(call.name==="drop_item"||call.name==="pick_up_item"){
        if(!menu.tools.includes(call.name)||!menu.physicalItems||physicalItemBlocker(call.name,call.itemId,menu.physicalItems))throw Error("Item transfer unavailable");
        const moved=await transferPhysicalItem(env.DB,position,call.name,call.itemId,decisionKey);
        toolOutcome=moved.message;
        await recordToolEvent(env.DB,"tool",moved.message,moved.event,moved.eventId);
      } else if(call.name==="fill_pot"||call.name==="plant_pot_seed"||call.name==="water_pot"){
        if(!menu.tools.includes(call.name)||!menu.nursery||nurseryBlocker(call.name,call,menu.nursery))throw Error("Nursery operation unavailable");
        const result=await operateNursery(env.DB,position,call.name,call,decisionKey,now.getTime());
        toolOutcome=result.message;
        await recordToolEvent(env.DB,"tool",result.message,result.event,result.eventId);
      } else if (call.name === "pick_flowers") {
        if(!menu.flowerPatchIds.includes(call.patchId))throw Error("No pickable flowers adjacent");
        const picked=await pickFlowers(env.DB,position,call.patchId,decisionKey);
        toolOutcome=picked.message;
        await recordToolEvent(env.DB,"tool",toolOutcome,"FLOWERS_PICKED",picked.eventId);
        // A committed pick proves its source and the items actually collected.
        flowerGoalTargets=[picked.patchId,"wildflower",...(picked.bonus&&!picked.bonus.ground?["flower_seed"]:[])];
        noveltyEvidence=verifiedActivityEvidence(call.name,{
          subject:picked.patchId,
          seedFound:picked.seed && !(state.curiosityNoveltyKeys??[]).includes("wildflowers:first_seed"),
          completed:true
        });
      } else if (call.name === "edit_wildflower_patch") {
        if(!menu.tools.includes(call.name)||!menu.editFlowerPatchIds?.includes(call.patchId)||
          (call.destination!=="clear"&&!menu.editFlowerDirections?.includes(call.destination)))throw Error("Patch edit not available here");
        const edited=await editWildflowerPatch(env.DB,position,call.patchId,call.destination,decisionKey);
        toolOutcome=edited.message;
        actionOutcome=edited.outcome;
        await recordToolEvent(env.DB,"tool",toolOutcome,edited.event,edited.eventId);
      } else if (call.name === "plant_wildflower_seed") {
        if(!menu.flowerPlantDirections.includes(call.direction))throw Error("Cannot plant there");
        const planted=await plantFlowerSeed(env.DB,position,call.direction,decisionKey);
        toolOutcome=planted.message;
        flowerGoalTargets=[planted.id,"flower_seed"];
        await recordToolEvent(env.DB,"tool",toolOutcome,"FLOWER_SEED_PLANTED");
        noveltyEvidence=verifiedActivityEvidence(call.name,{subject:planted.id,completed:true});
      } else if (call.name === "discard_wildflower") {
        if(!menu.heldFlowerKinds.includes(call.kind))throw Error("Flower item not carried");
        toolOutcome=await discardWildflower(env.DB,call.kind,decisionKey);
        await recordToolEvent(env.DB,"tool",toolOutcome,"FLOWER_DISCARDED");
        actionOutcome=discardActionOutcome(call.name,call.kind);
      } else if (call.name === "pick_fruit") {
        if(!menu.pickTreeIds.includes(call.treeId))throw Error("Fruit picking was not available");
        const picked=await traced(env.DB,"inspect",`Pick fruit from ${call.treeId}`,
          ()=>pickFruit(env.DB,call.treeId,position,decisionKey,Math.random,now.getTime()),v=>`Picked ${v.fruit} from ${v.treeId}`);
        pickedFruit=picked;
        toolOutcome=picked.message;
        await recordToolEvent(env.DB,"tool",toolOutcome,"PICK_OK",picked.eventId);
        verifiedExperience={type:"picking",subject:picked.treeId,fruit:picked.fruit,inventoryBefore:food.inventory.length,inventoryAfter:food.inventory.length+1};
        noveltyEvidence=verifiedActivityEvidence(call.name,{subject:picked.treeId});
      } else if (call.name === "eat_fruit" || call.name === "eat_item") {
        const subject=call.name==="eat_fruit"?call.fruit:call.item;
        if(call.name==="eat_fruit"&&!menu.heldFruit.includes(call.fruit))throw Error("Fruit not carried");
        if(call.name==="eat_item"&&(!menu.tools.includes(call.name)||!menu.edibleItems?.includes(subject)))
          throw Error("Food not offered");
        const eaten=await traced(env.DB,"inspect",`Eat ${subject}`,
          ()=>eatItem(env.DB,subject,state.emotions.hunger,rate,pickedFruitToEat),
          v=>`Hunger ${v.before}% to ${v.after}%`);
        state.emotions.hunger=eaten.hunger;
        toolOutcome=describeMeal({...(isFruit(subject)?{fruit:subject}:{item:subject}),
          beforeFullness:100-eaten.before,afterFullness:100-eaten.after,censored:eaten.censored});
        await recordToolEvent(env.DB,"tool",toolOutcome,"EAT_OK");
        actionOutcome=mealActionOutcome(subject,100-eaten.before,100-eaten.after,eaten.censored,call.name);
        verifiedExperience={type:"eating",subject,before:eaten.before,after:eaten.after,censored:eaten.censored};
        noveltyEvidence=verifiedActivityEvidence(call.name,{subject,censored:eaten.censored,difference:eaten.after-eaten.before});
      } else if (call.name === "discard_fruit") {
        if(!menu.heldFruit.includes(call.fruit))throw Error("Fruit not carried");
        await discardFruit(env.DB,call.fruit);
        toolOutcome=`DISCARD OK: ${call.fruit} fruit.`;
        await recordToolEvent(env.DB,"tool",toolOutcome,"DISCARD_OK");
        actionOutcome=discardActionOutcome(call.name,call.fruit);
      } else if (call.name === "cancel_sale") {
        if(!menu.saleQuote||!menu.tools.includes(call.name)||!nearObject(position,"store_001"))
          throw Error("No pending shop sale to cancel");
        toolOutcome="Shop: Sale cancelled. No items sold or coins exchanged.";
        await recordToolEvent(env.DB,"tool",toolOutcome,"SELL_CANCELLED");
      } else if (call.name === "sell_item" || call.name === "confirm_sale") {
        const quote=menu.saleQuote;
        if(call.name==="confirm_sale"&&(!quote||!menu.tools.includes("confirm_sale")||call.quantity>quote.max))
          throw Error("No matching shop quantity choice");
        const item=call.name==="sell_item"?call.item:quote!.item;
        if(!menu.tools.includes(call.name)||!menu.saleItems.includes(item))throw Error("Item not offered for sale");
        const result=await traced(env.DB,"vending",`Execute ${call.name}`,
          ()=>sellItem(env.DB,position,item,decisionKey,call.name==="confirm_sale"?call.quantity:undefined),
          r=>"sold" in r?r.sold:"Awaiting quantity");
        if("quote" in result){
          newSaleQuote=result.quote;
          toolOutcome=`Shop: You have ${result.quote.max} × ${item}. How many to sell (1–${result.quote.max}), or cancel? ${result.quote.price} coin(s) each. Nothing sold yet.`;
          await recordToolEvent(env.DB,"tool",toolOutcome,"SELL_QUANTITY_REQUEST");
        } else {
          toolOutcome="SELL_ITEM OK: "+result.sold;
          await recordToolEvent(env.DB,"tool",toolOutcome,"SELL_ITEM_OK");
          actionOutcome=result.outcome;
          noveltyEvidence=verifiedActivityEvidence("sell_item",{subject:item,completed:true});
        }
      } else if(call.name==="cancel_action_resolution"){
        if(!state.pendingActionResolution)throw Error("No pending action to cancel");
        const current=resolveAction(state.pendingActionResolution,menu);
        toolFailed=call.reason==="unavailable";
        toolOutcome=call.reason==="unavailable"&&current.status==="blocked"?current.reason:"Action cancelled. Nothing changed.";
        await recordToolEvent(env.DB,"tool",toolOutcome,call.reason==="unavailable"?"ACTION_RESOLUTION_BLOCKED":"ACTION_RESOLUTION_CANCELLED");
      } else if (call.name === "take_can" || call.name === "fill_can" || call.name === "plant_seed" || call.name === "water_plot" || call.name === "harvest_crop") {
        if(!menu.gardenTools.includes(call.name))throw Error("Garden or store action unavailable");
        if("plotId" in call && !allotmentMenuTargets(menu,call.name).includes(call.plotId))throw Error("Plot action prerequisites changed");
        if(call.name==="plant_seed"){
          const pending:PendingActionResolution={action:"plant_seed",target:call.plotId};
          const resolution=resolveAction(pending,menu);
          if(resolution.status==="blocked"){
            toolFailed=true;
            toolOutcome="Planting blocked: "+resolution.reason;
            await recordToolEvent(env.DB,"tool",toolOutcome,"ACTION_RESOLUTION_BLOCKED");
            return {toolOutcome,actionOutcome,verifiedExperience,noveltyEvidence,toolFailed,outcomeEventId,toolEventId,
              walkedSteps,drawMarks,flowerGoalTargets,startedSketch,committedEvent,newActionResolution,newSaleQuote,pickedFruit,effect:undefined};
          }
          if(d.actionResolutionConfirmed){
            if(state.pendingActionResolution?.action!==pending.action||state.pendingActionResolution.target!==pending.target||
              !call.seed||!menu.gardenSeedIds?.includes(call.seed))throw Error("Selected seed is no longer available");
            resolvedSeed=call.seed;
          }else if(resolution.status==="choose"){
            newActionResolution=resolution.pending;
            toolOutcome=resolution.question+" Available: "+resolution.options.map(o=>o.label).join(", ")+", or cancel. Nothing planted yet.";
            await recordToolEvent(env.DB,"tool",toolOutcome,"ACTION_RESOLUTION_REQUEST");
            return {toolOutcome,actionOutcome,verifiedExperience,noveltyEvidence,toolFailed,outcomeEventId,toolEventId,
              walkedSteps,drawMarks,flowerGoalTargets,startedSketch,committedEvent,newActionResolution,newSaleQuote,pickedFruit,effect:undefined};
          }else if(resolution.tool.name==="plant_seed")resolvedSeed=resolution.tool.seed;
        }
        const result=await traced(env.DB,"vending",`Execute ${call.name}`,async()=>{
          if(call.name==="take_can")return takeCan(env.DB,position,decisionKey);
          if(call.name==="fill_can")return fillCan(env.DB,position,decisionKey);
          if(call.name==="plant_seed")return plantSeed(env.DB,position,call.plotId,decisionKey,resolvedSeed);
          if(call.name==="water_plot")return waterPlot(env.DB,position,call.plotId,decisionKey);
          if(call.name==="harvest_crop"){
            const harvested=await harvestCropResult(env.DB,position,call.plotId,decisionKey);
            actionOutcome=harvested.outcome;
            return harvested.message;
          }
          throw Error("Unknown garden tool");
        },v=>v);
        toolOutcome=`${call.name.toUpperCase()} OK: ${result}`;
        await recordToolEvent(env.DB,"tool",toolOutcome,call.name.toUpperCase()+"_OK");
        noveltyEvidence=verifiedActivityEvidence(call.name,{subject:"plotId" in call?call.plotId:undefined,completed:true});
      } else if (call.name === DRAFT_ACTION) {
        if(!menu.tools.includes(DRAFT_ACTION)||(call.sketchId!==null&&!menu.socialDraftSketchIds?.includes(call.sketchId)))
          throw Error("Private draft unavailable");
        await saveSocialDraft(env.DB,now,call);
        toolOutcome="Private draft saved for review. Nothing was posted.";
      } else if (call.name === "start_sketch") {
        if(!menu.tools.includes("start_sketch"))throw Error("Sketchbook unavailable or page already open");
        const started=await beginSketchResult(env.DB,call.title,call.intention,call.paper);
        startedSketch={id:started.id,title:started.title};
        toolOutcome=started.message;
        await recordToolEvent(env.DB,"tool",toolOutcome,"SKETCH_STARTED");
      } else if (call.name === "draw_strokes") {
        if(!menu.sketchIds.includes(call.sketchId))throw Error("Sketch unavailable");
        toolOutcome=await drawStrokes(env.DB,call.sketchId,call.strokes);
        drawMarks=call.strokes.length;
        if(call.recovery?.corrected)toolOutcome+=` Normalized colour format on ${call.recovery.corrected} mark(s).`;
        if(call.recovery?.skipped)toolOutcome+=` Skipped ${call.recovery.skipped} invalid mark(s); only valid marks were saved.`;
        await recordToolEvent(env.DB,"tool",toolOutcome,"SKETCH_DRAWN");
      } else if(call.name==="draw_program"){
        if(env.DRAWING_PROGRAM_ENABLED!=="true"||!menu.tools.includes(call.name)||!menu.sketchIds.includes(call.sketchId))throw new ProgramError("Drawing programs unavailable.");
        const result=await drawProgram(env.DB,call.sketchId,call.group,call.source);
        toolOutcome=result.message;drawMarks=result.marks;
        await recordToolEvent(env.DB,"tool",toolOutcome,result.changed?(result.marks?"SKETCH_DRAWN":"SKETCH_UNDONE"):result.read?"SKETCH_PROGRAM_READ":"SKETCH_PROGRAM_LISTED");
      } else if(call.name==="review_sketch"||call.name==="undo_sketch_stroke"||call.name==="set_sketch_paper"){
        if(!menu.tools.includes(call.name)||!menu.sketchIds.includes(call.sketchId))throw Error("Sketch tool unavailable");
        if(call.name==="set_sketch_paper")toolOutcome=await setSketchPaper(env.DB,call.sketchId,call.paper);
        else if(call.name==="review_sketch")toolOutcome=await reviewSketch(env.DB,call.sketchId);
        else toolOutcome=await undoSketchStroke(env.DB,call.sketchId);
        const event=call.name==="review_sketch"?"SKETCH_REVIEWED":call.name==="undo_sketch_stroke"?"SKETCH_UNDONE":"SKETCH_PAPER_CHANGED";
        await recordToolEvent(env.DB,"tool",toolOutcome,event);
      } else if(call.name==="hang_artwork"){
        if(!menu.galleryChoices?.some(work=>work.id===call.sketchId))throw Error("Artwork not available to hang here");
        toolOutcome=await setGalleryArtwork(env.DB,position,call.sketchId);
        await recordToolEvent(env.DB,"tool",toolOutcome,"GALLERY_ARTWORK_HUNG");
      } else if (call.name === "finish_sketch") {
        if(!menu.sketchIds.includes(call.sketchId))throw Error("Sketch unavailable");
        toolOutcome=await closeSketch(env.DB,call.sketchId,call.status);
        await recordToolEvent(env.DB,"tool",toolOutcome,"SKETCH_FINISHED");
        noveltyEvidence=verifiedActivityEvidence(call.name,{completed:call.status==="finished"});
      } else if (call.name === "expand_world") {
        if(!menu.tools.includes("expand_world"))throw Error("World expansion proposals unavailable");
        const description = `WORLD EXPANSION (${call.changeType}): ${call.title}\nTarget: ${call.target}\nProposal: ${call.description}\nReason: ${call.reason}`;
        const eventId=await recordToolEvent(env.DB,"request",description,"WORLD_EXPANSION_REQUEST");
        await recordCreatorRequest(env.DB,eventId,description,JSON.stringify([call.changeType,call.title.trim(),call.target.trim(),call.description.trim(),call.reason.trim()]));
        toolOutcome=`WORLD EXPANSION REQUESTED: ${call.title}; pending creator review. No world changes were made.`;
        await recordToolEvent(env.DB,"tool",toolOutcome,"WORLD_EXPANSION_QUEUED");
      } else if (call.name === "inspect_artwork") {
        if(!menu.inspectArtworkIds.includes(call.sketchId))throw Error("Artwork unavailable for paid inspection");
        toolOutcome=await inspectArtwork(env,call.sketchId);
        await recordToolEvent(env.DB,"tool",toolOutcome,"ARTWORK_INSPECTED");
        noveltyEvidence=verifiedActivityEvidence(call.name,{subject:String(call.sketchId),completed:true});
      } else if (call.name === "create_project") {
        if(!menu.tools.includes("create_project"))throw Error("Project limit reached");
        toolOutcome=await createProject(env.DB,call.title,call.objective,call.nextStep);
        await recordToolEvent(env.DB,"tool",toolOutcome,"PROJECT_CREATED");
        noveltyEvidence=verifiedActivityEvidence(call.name,{completed:true});
      } else if (call.name === "update_project") {
        if(!menu.projectIds.includes(call.projectId))throw Error("Project not editable");
        const update=await updateProject(env.DB,call.projectId,call.nextStep,call.progressNote,call.status);
        toolOutcome=update.text;
        await recordToolEvent(env.DB,"tool",toolOutcome,update.action);
        if(update.action==="PROJECT_UPDATED")noveltyEvidence=verifiedActivityEvidence(call.name,{completed:true});
      } else if (call.name === "buy_item") {
        if(!menu.vendingItemIds.includes(call.itemId))throw Error("Purchase not available at this position");
        const itemId=call.itemId;
        const purchase=await traced(env.DB,"vending",`Attempt to buy ${itemId}`,async()=>{
          if(itemId==="plant_pot"){
            const result=await buyPlantPot(env.DB,position,decisionKey);
            return {...result,item:{id:itemId,price:itemDefinition(itemId).buyPrice},coins:vending.coins-itemDefinition(itemId).buyPrice,success:true,firstAttempt:true};
          }
          if(itemId==="trowel"){
            const result=await buyTrowel(env.DB,position,decisionKey);
            return {...result,item:{id:itemId,price:itemDefinition(itemId).buyPrice},coins:vending.coins-itemDefinition(itemId).buyPrice,success:true,firstAttempt:true};
          }
          if(itemId==="mining_helmet")return buyMiningHelmet(env.DB,position);
          if(isAllotmentSeed(itemId)||itemId==="sketchpad"){
            const price=itemDefinition(itemId).buyPrice;
            const result=isAllotmentSeed(itemId)
              ? {...await buySeedsResult(env.DB,position,decisionKey,itemId),success:true}
              : await buySketchbookResult(env.DB,decisionKey);
            return {...result,item:{id:itemId,price},coins:vending.coins-(result.success?price:0),firstAttempt:result.success};
          }
          return attemptPurchase(env.DB,position,itemId,decisionKey);
        },result=>result.message);
        actionOutcome="outcome" in purchase?purchase.outcome??null:null;
        toolOutcome=purchase.message;
        if(!purchase.success)toolFailed=true;
        await recordToolEvent(env.DB,"tool",toolOutcome,purchase.success?"PURCHASE_OK":"PURCHASE_FAILED","eventId" in purchase?purchase.eventId:undefined);
        if(purchase.success)noveltyEvidence=verifiedActivityEvidence(call.name,{subject:call.itemId,completed:true});
        if(!purchase.success)verifiedExperience={type:"purchase_blocked",subject:purchase.item.id,
          price:purchase.item.price,coins:purchase.coins,firstAttempt:purchase.firstAttempt};
      } else if (call.name === "remember_object") {
        const beforeNote = await env.DB.prepare("SELECT object_id FROM object_notes WHERE object_id=?")
          .bind(call.objectId).first();
        const saved = await traced(env.DB,"label",`Save Nimo note for ${call.objectId}`,
          ()=>saveObjectNote(env.DB,call.objectId,call.label,call.note),
          result=>`Saved personal label and note for ${result.objectId}`);
        toolOutcome = `OBJECT NOTE OK: ${saved.objectId}. Label: ${saved.label}. Note: ${saved.note}`;
        await recordToolEvent(env.DB,"tool",toolOutcome,"OBJECT_NOTE_OK");
        verifiedExperience={type:"object_note",subject:saved.objectId,first:!beforeNote};
        noveltyEvidence=verifiedActivityEvidence(call.name,{subject:saved.objectId,first:!beforeNote});
        await recordReward(env.DB,decisionKey,"remember_object",
          beforeNote?REWARD_POINTS.revisedObjectNote:REWARD_POINTS.firstObjectNote,
          `${saved.objectId}: ${beforeNote?"revised":"first"} note`);
      }
    } catch (err) {
      toolFailed=true;
      actionOutcome=err instanceof ActionBlocked?err.outcome:null;
      if(call.name==="draw_program"){
        toolOutcome="Drawing program rejected; no change confirmed. "+(err instanceof ProgramError?err.message:"Check geometry and active sketch.");
        await recordToolEvent(env.DB,"tool",toolOutcome,"SKETCH_PROGRAM_FAILED");
        return {toolOutcome,actionOutcome,verifiedExperience,noveltyEvidence,toolFailed,outcomeEventId,toolEventId};
      }
      if(call.name==="manage_tool"||call.name==="run_tool"){
        toolOutcome="Utility failed: "+(err instanceof Error&&/^(Utility |Daily utility |Test the current )/.test(err.message)?err.message:"execution unavailable");
        await recordToolEvent(env.DB,"tool",toolOutcome,"CREATED_TOOL_FAILED");
        return {toolOutcome,actionOutcome,verifiedExperience,noveltyEvidence,toolFailed,outcomeEventId,toolEventId,effect:undefined,newActionResolution:undefined,newSaleQuote:undefined,pickedFruit:undefined};
      }
      if(call.name===WEBSITE_ACTION){
        toolOutcome="Website project action not confirmed; check the private result.";
        await recordToolEvent(env.DB,"tool",toolOutcome,"WEBSITE_PROJECT_FAILED");
        return {toolOutcome,actionOutcome,verifiedExperience,noveltyEvidence,toolFailed,outcomeEventId,toolEventId,effect:undefined,newActionResolution:undefined,newSaleQuote:undefined,pickedFruit:undefined};
      }
      if(call.name===TERMINAL_ACTION){
        toolOutcome="Terminal could not confirm a private draft save.";
        await recordToolEvent(env.DB,"tool",toolOutcome,"TERMINAL_DRAFT_FAILED");
        return {toolOutcome,actionOutcome,verifiedExperience,noveltyEvidence,toolFailed,outcomeEventId,toolEventId,effect:undefined,newActionResolution:undefined,newSaleQuote:undefined,pickedFruit:undefined};
      }
      if(call.name===DRAFT_ACTION)return {toolOutcome:"Private draft could not be saved.",verifiedExperience,
        noveltyEvidence,toolFailed,outcomeEventId,toolEventId,effect:undefined,newActionResolution:undefined,newSaleQuote:undefined,pickedFruit:undefined};
      toolOutcome = `${call.name === "travel_to" ? "TRAVEL" : call.name === "inspect" ? "INSPECT" : call.name === "remember_object" ? "OBJECT NOTE" : call.name === "buy_item" ? "PURCHASE" : call.name==="edit_wildflower_patch"?"PATCH EDIT":"WRITE"} FAILED: ${err instanceof Error ? err.message : String(err)}`;
      if(call.name==="travel_to") {
        const reason=err instanceof JourneyError ? err.code : "execution_error";
        toolOutcome=JSON.stringify({attempted:{x:call.x,y:call.y},actual:displayPoint(await getPosition(env.DB)),reason});
      }
      await recordReward(env.DB,decisionKey,call.name,REWARD_POINTS.failedAction,toolOutcome);
      await recordToolEvent(env.DB, "tool", toolOutcome, call.name === "travel_to" ? "TRAVEL_ERROR" : call.name === "inspect" ? "INSPECT_ERROR" : call.name === "remember_object" ? "OBJECT_NOTE_ERROR" : call.name === "buy_item" ? "PURCHASE_ERROR" : call.name==="edit_wildflower_patch"?"WILDFLOWER_EDIT_ERROR":"WRITE_ERROR");
      verifiedExperience={type:"failure",subject:call.name,reason:err instanceof Error?err.message:String(err)};
    }
  }
  return {toolOutcome,actionOutcome,verifiedExperience,noveltyEvidence,toolFailed,outcomeEventId,toolEventId,
    walkedSteps,drawMarks,flowerGoalTargets,plantedSeed:toolFailed?undefined:resolvedSeed,startedSketch:toolFailed?undefined:startedSketch,committedEvent:toolFailed?undefined:committedEvent,
    newActionResolution:toolFailed?undefined:newActionResolution,newSaleQuote:toolFailed?undefined:newSaleQuote,pickedFruit:toolFailed?undefined:pickedFruit,effect:toolFailed?undefined:movementEffect??effectFromExperience(verifiedExperience)};
}

