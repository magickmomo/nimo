import {plantContainerSnapshot} from "../plant-containers";
import {nurseryActions,nurseryOffers} from "../decision/nursery-capabilities";
import {harvestOffers,type HarvestObservation} from "../decision/harvest-capabilities";
import {carriedPhysicalItems} from "../../../shared/world-model/physical-items";
import {nearbyGroundItems,visibleGroundItems} from "../physical-items";
import {physicalItemOffers,physicalItemActions} from "../decision/physical-item-capabilities";
import {interactionLook} from "./interaction-look";
import {documentsEnabled,documentAction,documentText,documentMemory,withoutDocumentEvents} from "../workspace/document-policy";
import {utilityOffers,utilityTarget} from "../decision/utility-capabilities";
import {observeUtilities,utilityPlannerCardFromObservation,worldApiSnapshot} from "../created-tools";
import {isByTerminal as isByUtilityTerminal} from "../../../shared/world-model/terminal";
import {energyEnabled,finishRest,hasRestTime,restEnabled,startRest,workCost} from "./rest-energy";
import {withReceiptEntities} from "../decision/receipt-identity-store";
import {receiptRefs,bindRequirements} from "../decision/entity-identity";
import {applyBoundedGoal,milestones} from "../decision/bounded-goal";
import {completionReceiptAfter,goalReviewPilotActive,type GoalReviewState} from "../decision/goal-review";
import { persistReflection } from "../reflection-commitment";
import {WEBSITE_ACTION,TERMINAL_ACTION} from "../action-menu";
import {websitePlannerCard,websiteLifecycleEnabled} from "../website-lifecycle";
import {artifactFocus,recallWebsiteArtifacts,websiteStableGoalsEnabled,type WebsiteRecall} from "../memory/website-artifacts";
import {websiteInteraction} from "../website-interaction";
import {readWebsiteResult} from "../website-projects";
import {withTerminalAction} from "../terminal";
import {listGalleryChoices} from "../gallery-wall";
import {readMarker,withMarkerMenu} from "../world/discovery-marker";
import {failureDiagnostic,failureReason} from "../decision/decision-failure";
import {safeSketchRejectionMessage} from "../decision/sketch-rejection";
import {actionDecision,beginActionSequence,canContinueSequence,alreadyWateredQueueTarget,type ActionSequence} from "../decision/action-sequence";
import {allotmentOffers} from "../decision/allotment-capabilities";
import {oracleBudgetAvailable,oracleLimit,ORACLE_RESERVATION} from "../oracle-budget";
import { rememberActionOutcome, consolidatePersonalExperiences, objectMemory, recallMemories, selectRelevantMemories, recordExperience, isCriticalFullness, type NeedEffect, type UrgentNeed } from "../memory";
import {travelOptions} from "../decision/travel-options";
import { BudgetBlocked, nextPilotSlot } from "../api-budget";
import {continueBudgetBenchRest,isBudgetBenchRestDue,type BudgetPause} from "./bench-rest";
import { progressAt, recordProgress } from "../intention-progress";
import { decide, type ModelDecision, type PendingVisitorMessage } from "../decision/decide";
import {liveHourly,type HourlyResult} from "../decision/live-hourly";
import { fullnessFromHunger, updateEmotions } from "../../../shared/world-model/world";
import { isFruit, isConsumable, hungerRate, refreshFood, foodView } from "../food";
import { REWARD_POINTS, recordReward, pendingRewards } from "../rewards";
import { computePriorityPolicy, priorityBlockReason } from "../priority-policy";
import { buildActionMenu, DRAFT_ACTION, PROPOSE_MARKER, withGalleryChoices, withSocialDraft } from "../action-menu";
import { itemDefinition, saleableCarriedItems, type ItemKind } from "../../../shared/world-model/item-registry";
import { nextVisitorIntent } from "../visitor-intent";
import { vendingSnapshot, isAdjacentToVending } from "../vending";
import { curiosityStep, choiceName, recentChoices, noveltyAssessment } from "../curiosity";
import { awakeElapsedSeconds } from "../sleep-schedule";
import { adjacentToOracle, recentOracle, oracleInvitation, freeOracleRemaining, ORACLE_COST, ORACLE_FREE_DAILY } from "../oracle";
import { gardenSnapshot, adjacent, nearObject } from "../garden";
import { FLOWER_PICK_REQUIRED_SLOTS, refreshWildflowers, wildflowerSnapshot, plantableDirections, visibleFlowerPatches, editablePatchIds, openGardenDirections, FLOWER_PATCH_LIMIT } from "../wildflowers";
import { requestContext, recordCreatorRequest } from "../creator-requests";
import { projectList } from "../projects";
import { sketchbookSnapshot } from "../sketchbook";
import { ARTWORK_INSPECTION_COST, artworkInspectionAvailable } from "../artwork-inspection";
import { startTrace, finishTrace } from "../action-trace";
import { saveDecisionInputAudit, type DecisionInputAudit } from "../decision-input-audit";
import { advanceJourney, recordSight } from "../journeys";
import { destination, objectAt, modelPerception, displayPoint, WORLD_SIZE } from "../../../shared/world-model/world-map";
import { events, INTENTION_RATIONALE, journalDecisionFailure } from "../journal/events";
import type { DocumentRow } from "../workspace/documents";
import { AVAILABLE_TOOLS } from "../world/available-tools";
import { decisionEnvironmentMemory } from "../world/environment-memory";
import { getWalkablePosition } from "../world/position";
import { getWorld, type WorldState } from "../world/read-world";
import { autonomousEnabled, manualAutonomousEnabled } from "../world/world-control";
import type { Env } from "../bindings";
import { drainAgentInbox } from "../http/agent-mailbox";
import { log } from "../journal/write-event";
import { utcDay as day } from "../utc-day";
import { executeAction } from "./execute-action";
import { dueSocialDraftInvitation } from "../social-draft-invitation";

type BudgetWorldState = WorldState & {budgetPause?:BudgetPause};
function budgetPause(state:WorldState){return (state as BudgetWorldState).budgetPause??null;}

const DECISION_INTERVAL_MS = 30_000; // At most two decisions per minute while idle.
export const QUEUED_STEP_INTERVAL_MS = 5_000; // Allow time for each completed action to be visible.
const DECISION_CLAIM_LEASE_MS = 120_000; // Prevent overlapping model calls; recover if a Worker dies.

// A visitor message remains pending until a verified reply is journalled.
async function pendingVisitorMessage(db: D1Database): Promise<PendingVisitorMessage | null> {
  return db.prepare(`SELECT v.id,v.created_at,v.content FROM events v
    WHERE v.kind='visitor'
      AND NOT EXISTS (
        SELECT 1 FROM events r
        WHERE r.action = 'REPLY_TO:' || CAST(v.id AS TEXT)
      )
    ORDER BY v.id ASC LIMIT 1`).first<PendingVisitorMessage>();
}

// Optional isolated replay hook. Live planning is controlled by the independent feature flag.
type HourlyPursuit = {goal:string;why:string;successCriteria:string[];firstStep:string;expiresAt:number};
type HourlyHook = (context:unknown,now:Date)=>Promise<{pursuit?:HourlyPursuit;rotated:boolean;completed?:boolean}>;
export async function tick(env: Env, experiment = false, hourly?:HourlyHook) {
  const isAwake = experiment ? manualAutonomousEnabled : autonomousEnabled;
  const now = new Date();
  // Sleep stops decisions *before* any model call or usage quota reservation.
  if (!(await isAwake(env.DB))) return { status: "sleeping" };
  // Recover buffered messages before Nimo makes a new decision.
  await drainAgentInbox(env);
  // Complete or advance an existing journey before considering another LLM call.
  // No AI decisions occur while the physical action remains in progress.
  const world = await getWorld(env.DB);
  const paused=budgetPause(world.state);
  const allowRest=env.REST_ACTION_ENABLED!=="false";
  const curiosityEnabled=env.CURIOSITY_ENABLED!=="false";
  const timedRest=allowRest&&restEnabled(env), spendsEnergy=allowRest&&energyEnabled(env);
  const activeRest=timedRest?world.state.restPause:undefined;
  let restInterruptedByVisitor=false,restInterruptedByHunger=false;
  if(activeRest&&hasRestTime(activeRest,now)){
    const [visitor,rate]=await Promise.all([pendingVisitorMessage(env.DB),hungerRate(env.DB)]);
    const last=world.state.lastTick?Date.parse(world.state.lastTick):NaN;
    const elapsed=Number.isFinite(last)?awakeElapsedSeconds(new Date(last),now):0;
    restInterruptedByVisitor=!!visitor;
    restInterruptedByHunger=isCriticalFullness(fullnessFromHunger(
      updateEmotions(world.state.emotions,elapsed,now.getUTCHours(),false,rate).hunger));
    if(!restInterruptedByVisitor&&!restInterruptedByHunger)return {status:"resting" as const};
  }
  const benchWalk=!experiment&&env.API_BUDGET_ENABLED==="true"&&isBudgetBenchRestDue(paused,now);
  const journey = await advanceJourney(env.DB, now, !benchWalk);
  if (journey.status === "travelling" || journey.status === "paused")
    return {status:"action_in_progress"};
  if (benchWalk) return continueBudgetBenchRest(env.DB,paused,now);
  // A completed journey does not alter next_tick. The existing persisted
  // deadline was established AFTER the previous decision finished; lastTick
  // records its start and must never be used to shorten that cooldown.
  if (Date.parse(world.next_tick) > now.getTime() && paused && env.API_BUDGET_ENABLED==="true") return {status:"budget_wait"};
  if (!experiment && Date.parse(world.next_tick) > now.getTime()) return { status: "not_due" };
  const lastDecision = world.state.lastTick ? Date.parse(world.state.lastTick) : NaN;
  const pilot=env.STABLE_TRAVEL_PILOT==="true"&&(env.OPENAI_MODEL??"gpt-6-luna")==="gpt-6-luna";
  const experimentalGoalReview=experiment?env.EXPERIMENT_GOAL_REVIEW==="true":goalReviewPilotActive(pilot,env.GOAL_REVIEW_PILOT_UNTIL,now);
  const pilotPacing=pilot&&!experiment&&env.API_BUDGET_ENABLED==="true";
  const fastQueue=env.FAST_ACTION_QUEUE==="true"&&env.ACTION_SEQUENCES==="true";
  if (!experiment && !(fastQueue&&world.state.actionSequence) && Number.isFinite(lastDecision) && now.getTime() < lastDecision + DECISION_INTERVAL_MS)
    return { status: "not_due" };

  // Atomically reserve a lease longer than a typical model call, so simultaneous
  // cron invocations or manual ticks cannot start a second request.
  const leaseUntil = new Date(now.getTime() + DECISION_CLAIM_LEASE_MS).toISOString();
  const claimed = await env.DB.prepare(
    "UPDATE world SET next_tick=? WHERE id=1 AND next_tick=?"
  ).bind(leaseUntil, world.next_tick).run();
  if (claimed.meta.changes !== 1) return { status: "already_claimed" };
  if(activeRest){
    const settled=finishRest(activeRest,now,world.state.emotions.energy,spendsEnergy,restInterruptedByVisitor,restInterruptedByHunger);
    const stored=await env.DB.prepare("UPDATE world SET state=json_set(json_remove(state,'$.restPause'),'$.emotions.energy',?,'$.lastRestRecap',json(?),'$.lastRestedAt',NULL) WHERE id=1 AND next_tick=?")
      .bind(settled.energy,JSON.stringify(settled.recap),leaseUntil).run();
    if(stored.meta.changes!==1)return {status:"already_claimed"};
    delete world.state.restPause;
    world.state.emotions.energy=settled.energy;
    world.state.lastRestRecap=settled.recap;
    world.state.lastRestedAt=null;
  }
  let invitedDay:string|undefined;
  let nextPaidAt=pilotPacing?nextPilotSlot(now):0;
  const releaseDecisionSlot = async (runAt=Math.max(nextPaidAt,Date.now() + DECISION_INTERVAL_MS)) => {
    // Minimum 30s after finishing, not simply 30s after starting the LLM call.
    const eligibleAt = new Date(runAt).toISOString();
    if(invitedDay){
      await env.DB.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastSocialInvitationDay',?) WHERE id=1 AND next_tick=?")
        .bind(eligibleAt,invitedDay,leaseUntil).run();
    }else await env.DB.prepare("UPDATE world SET next_tick=? WHERE id=1 AND next_tick=?")
      .bind(eligibleAt,leaseUntil).run();
  };
  if (!(await isAwake(env.DB))) {
    await releaseDecisionSlot();
    return { status: "sleeping" };
  }

  const last = world.state.lastTick ? Date.parse(world.state.lastTick) : NaN;
  const needsUntil=paused ? new Date(Math.min(now.getTime(),Date.parse(paused.startedAt))) : now;
  const elapsed = Number.isFinite(last) ? awakeElapsedSeconds(new Date(last),needsUntil) : 60;
  // Recall and perception are read-side preparation, not meaningful autonomous
  // actions. Keep them out of D1 action_trace: each start/finish touches indexed
  // rows and runs for every decision, consuming the daily rows-written quota.
  const allowDocuments=documentsEnabled(env);
  const [rawHistory,workspace,memory,objects,pendingMessage,projects,creatorRequests,sketchbook,oracleHistory,rate] = await Promise.all([
    events(env.DB,120),allowDocuments?env.DB.prepare("SELECT path,revision FROM documents ORDER BY updated_at DESC LIMIT 12")
      .all<Pick<DocumentRow,"path"|"revision">>().then(r=>r.results):Promise.resolve([]),
    decisionEnvironmentMemory(env.DB,env.COMPACT_CONTEXT==="true"),objectMemory(env.DB),pendingVisitorMessage(env.DB),projectList(env.DB),requestContext(env.DB),sketchbookSnapshot(env.DB,true,false,env.DRAWING_PROGRAM_ENABLED==="true"),recentOracle(env.DB,12),hungerRate(env.DB),
  ]);
  const history=allowDocuments?rawHistory:withoutDocumentEvents(rawHistory);
  let emotions = updateEmotions(world.state.emotions, elapsed, now.getUTCHours(), false, rate);
  const position = await getWalkablePosition(env.DB);
  await recordSight(env.DB,position);
  await refreshWildflowers(env.DB,now.getTime());
  const wildflowers=await wildflowerSnapshot(env.DB);
  const perception = modelPerception(position,WORLD_SIZE);
  const worldEditing=env.WORLD_EDITING_ENABLED==="true";
  const looseItems=await nearbyGroundItems(env.DB,position);
  const flowerPerception = {...perception,groundItems:visibleGroundItems(looseItems,perception.visibleTiles),
    wildflowers:visibleFlowerPatches(position,wildflowers.patches,perception.visibleTiles)};
  await refreshFood(env.DB,now.getTime());
  const food=await foodView(env.DB);
  const vending=await vendingSnapshot(env.DB);
  const garden=await gardenSnapshot(env.DB,now.getTime());
  const markerEnabled=env.DISCOVERY_MARKER_ENABLED==="true"&&!pendingMessage;
  const marker=await readMarker(env.DB);
  const pots=await plantContainerSnapshot(env.DB,now.getTime(),position);
  const flowerObstacles=[...garden.plots,...(marker?[marker]:[]),...pots.flatMap(p=>p.position?[p.position]:[])];
  const edibleItems=[...new Set([...food.inventory.map(i=>i.fruit),...[...garden.inventory,...wildflowers.inventory].map(i=>i.kind).filter(isConsumable)])];
  const urgentNeed:UrgentNeed|undefined=isCriticalFullness(fullnessFromHunger(emotions.hunger))?{
    metric:"fullness",improve:"increase",carried:[...food.inventory.map(item=>"fruit:"+item.fruit),...edibleItems.map(item=>"food:"+item)],
    known:food.trees.flatMap(tree=>tree.seen_fruit&&tree.last_inspected_at&&(tree.last_seen_stock??0)>0
      ? ["fruit:"+tree.seen_fruit]:[]),
  }:undefined;
  const recalled=await recallMemories(env.DB,Boolean(urgentNeed));
  const longTermMemories=allowDocuments?recalled:recalled.filter(m=>!documentMemory(m));
  const actionHistory=recentChoices(world.state.curiosityActionHistory);
  const earlierRewards = await pendingRewards(env.DB, world.state.rewardCursor ?? 0);
  const lastRewardId = earlierRewards.at(-1)?.id ?? (world.state.rewardCursor ?? 0);
  // Journey completion and Oracle answers are asynchronous. Their durable,
  // verified rewards become curiosity signals on the next decision. Multiple
  // new tiles from one journey satisfy curiosity once, not once per tile.
  const foundNewPlace=earlierRewards.some(r=>r.action==="explore_tile"&&r.points>0);
  const researchCompleted=earlierRewards.some(r=>r.action==="oracle_answered");
  const asyncNovelty=(foundNewPlace?0.16:0)+(researchCompleted?0.16:0);
  if(curiosityEnabled)emotions={...emotions,curiosity:Math.max(0,Math.min(1,(emotions.curiosity??0.35)-asyncNovelty))};
  // Messages do not modify paused needs.
  const state: WorldState = { ...world.state, emotions, rewardCursor: lastRewardId,
    ...(curiosityEnabled?{curiosityActionHistory:actionHistory}:{}), tools: AVAILABLE_TOOLS.filter(tool=>(allowRest||tool!=="rest")&&(allowDocuments||!documentAction(tool))&&(worldEditing||tool!=="edit_wildflower_patch")) };
  // Capacity is a live prerequisite, not something that must be learned by failing.
  const flowerPickBagBlocked=garden.capacity-garden.inventoryUsed<FLOWER_PICK_REQUIRED_SLOTS;
  delete state.flowerPickBagBlocked; // Clear the legacy persisted failure latch.
  if(!allowRest){
    delete state.restPause;
    delete state.lastRestRecap;
    if(state.boundedGoal?.contract.outcomes.slice(state.boundedGoal.evidence.length).includes("rest")){
      state.boundedGoal=null;
      state.currentGoal=null;
    }
  }
  if(!allowDocuments){
    if(documentText(state.currentActivity))state.currentActivity="";
    if(documentText(state.currentGoal)){
      state.currentGoal=null;state.boundedGoal=null;delete state.intentionProgress;
    }
    if(documentText(state.pendingIntent?.text))state.pendingIntent=null;
    if(documentText(state.lastBoundedGoal?.goal))delete state.lastBoundedGoal;
    if(state.intentionProgress)state.intentionProgress={...state.intentionProgress,
      attempts:state.intentionProgress.attempts.filter(a=>!documentAction(a.action)&&!documentText(a.outcome)),
      lastTransition:documentText(state.intentionProgress.lastTransition?.goal)||documentText(state.intentionProgress.lastTransition?.reason)?null:state.intentionProgress.lastTransition};
    if(state.actionSequence?.remaining.some(a=>documentAction(a.name)))delete state.actionSequence;
    if(documentText(state.lastDecisionRejection?.attemptedAction))delete state.lastDecisionRejection;
  }
  // Update curiosity only after a completed decision; errors and rejected actions
  // must not mutate the meter or the ten-choice history.
  const priority = computePriorityPolicy({...state.emotions,boredom:0}, objects, pendingMessage !== null);
  const seenObjectIds = objects.filter(item=>memory.seen.some(tile=>tile.x===item.x&&tile.y===item.y)).map(item=>item.id);
  const harvestObservation:HarvestObservation={position,freeSlots:garden.capacity-garden.inventoryUsed,targets:[
   ...food.trees.flatMap(t=>{const tree=perception.visibleObjects.find(o=>o.id===t.id);
     return tree?[{id:t.id,kind:"fruit" as const,x:tree.position.x-1,y:tree.position.y-1,stock:t.last_seen_stock}]:[];}),
   ...wildflowers.patches.map(p=>({id:p.id,kind:"flowers" as const,x:p.x,y:p.y,stock:p.blooms}))
  ]};
  const harvestTargets=harvestOffers(harvestObservation);
  const adjacentTreeIds=harvestTargets.pick_fruit;
  const adjacentPlots=garden.plots.filter(p=>adjacent(position,p)).map(p=>p.id);
  const can=garden.inventory.find(i=>i.kind==="watering_can");
  const waterUnits=can?.water_units??0;
  const besideWell=nearObject(position,"well_001");
  const localPlots=garden.plots.filter(p=>adjacentPlots.includes(p.id));
  const dryPlots=localPlots.filter(p=>p.stage==="dry");
  const {seedIds,plantPlotIds,waterPlotIds,harvestPlotIds}=allotmentOffers(garden,adjacentPlots,env.EXACT_ACTION_SCHEMA==="true");
  const gardenTools:string[]=[];
  const saleItems:string[]=[];
  const saleCounts=new Map<string,number>();
  let saleQuote:WorldState["saleQuote"];
  if(besideWell){
    if(!can)gardenTools.push("take_can");
    if(can&&waterUnits<3)gardenTools.push("fill_can");
  }
  if(plantPlotIds.length)gardenTools.push("plant_seed");
  if(waterPlotIds.length)gardenTools.push("water_plot");
  if(harvestPlotIds.length)gardenTools.push("harvest_crop");
  if(nearObject(position,"store_001")){
    const carried=[
      ...garden.inventory.map(i=>i.kind),
      ...food.inventory.map(i=>i.fruit),
      ...wildflowers.inventory.map(i=>i.kind)
    ] as ItemKind[];
    saleItems.push(...saleableCarriedItems(carried));
    for(const kind of carried)saleCounts.set(kind,(saleCounts.get(kind)??0)+1);
    // Only the next completed decision may confirm; recheck its stock and location.
    const pendingSale=state.saleQuote;
    if(pendingSale&&saleItems.includes(pendingSale.item)){
      const max=Math.min(pendingSale.max,saleCounts.get(pendingSale.item)??0);
      saleQuote={...pendingSale,max};
      gardenTools.push("confirm_sale","cancel_sale");
    } else if(saleItems.length)gardenTools.push("sell_item");
  }
  const oracleWithinReach=adjacentToOracle(position);
  const managedOracle=env.API_BUDGET_ENABLED==="true";
  const oracleEnabled=!managedOracle||oracleLimit(env)>=ORACLE_RESERVATION;
  const [oracleRemainingToday,oracleAvailable]=await Promise.all([
    managedOracle&&oracleEnabled
      ?freeOracleRemaining(env.DB)
      :Math.max(0,ORACLE_FREE_DAILY-(experiment&&env.EXPERIMENT_ACCESS==="true"?oracleHistory.length:
        oracleHistory.filter(q=>q.asked_at.slice(0,10)===day(now)&&q.status!=="failed").length)),
    !managedOracle||((oracleWithinReach||pilot)&&oracleBudgetAvailable(env,now)),
  ]);
  const experimentOracle=experiment&&env.EXPERIMENT_ACCESS==="true";
  const freeOracle=managedOracle?oracleRemainingToday>0:experimentOracle;
  const oracleIsBusy=!oracleAvailable||oracleHistory.some(q=>q.status==="pending"||q.status==="researching");
  const oracleEncounter={withinReach:oracleWithinReach,
    invitation:oracleWithinReach&&!world.state.oracleNearbyLastDecision&&!pendingMessage&&oracleEnabled
      ?oracleInvitation(true,oracleHistory[0]?.status??null,managedOracle):null,
    status:!oracleEnabled||(!oracleAvailable&&oracleWithinReach)?"unavailable":oracleHistory[0]?.status??"no question submitted yet",
    remainingToday:oracleRemainingToday,
    ...(oracleWithinReach?{cost:freeOracle?0:ORACLE_COST}:{}),
    ...(experimentOracle?{remainingRun:oracleRemainingToday}:{})};
  const baseMenu = buildActionMenu(priority,perception.directions,seenObjectIds,objects,pendingMessage !== null,food,adjacentTreeIds,
    {adjacent:isAdjacentToVending(position),inspected:vending.inspected,itemIds:vending.items.filter(item=>item.available && (item.id!=="sketchpad"||!sketchbook.owned)).map(item=>item.id)},
    {plotIds:adjacentPlots,tools:gardenTools,saleItems,saleCounts,saleQuote,seedIds,waterPlotIds,plantPlotIds,harvestPlotIds},
    {canCreate:projects.filter(p=>p.status==="active"||p.status==="paused").length<3,editableIds:projects.filter(p=>p.status==="active"||p.status==="paused").map(p=>p.id)},
     {owned:sketchbook.owned,activeId:sketchbook.active?.id??null,strokeCount:sketchbook.active?.stroke_count},
     {adjacent:oracleWithinReach,busy:oracleIsBusy||(!managedOracle&&oracleRemainingToday===0),coins:vending.coins,free:freeOracle},
     vending.coins>=ARTWORK_INSPECTION_COST&&sketchbook.drawings.some(d=>d.status==="finished"&&!d.inspection)&&await artworkInspectionAvailable(env,now) ? sketchbook.drawings.filter(d=>d.status==="finished"&&!d.inspection).map(d=>d.id) : [],
     {pickableIds:harvestTargets.pick_flowers,
      plantDirections:wildflowers.inventory.some(item=>item.kind==="flower_seed")
        ? plantableDirections(position,wildflowers.patches,flowerObstacles):[],
      carriedKinds:[...new Set(wildflowers.inventory.map(item=>item.kind))]},
     allowRest&&nearObject(position,"garden_nook_001"),[...perception.visibleObjects.map(o=>o.id),
       ...(env.COMPACT_SPATIAL_CONTEXT==="true"?flowerPerception.wildflowers.filter(p=>!p.inReach).map(p=>p.id):[])]);
  if(!pendingMessage){
    const physicalItems={position,canDrop:true,canPlacePot:!looseItems.some(i=>i.x===position.x&&i.y===position.y)&&!wildflowers.patches.some(i=>i.x===position.x&&i.y===position.y)&&!(marker?.x===position.x&&marker?.y===position.y),carried:carriedPhysicalItems(food.inventory,garden.inventory,wildflowers.inventory),
      ground:looseItems.filter(i=>perception.visibleTiles.some(t=>t.x===i.x+1&&t.y===i.y+1)),inventoryUsed:garden.inventoryUsed,capacity:garden.capacity};
    baseMenu.physicalItems=physicalItems;
    baseMenu.nursery={position,pots:pots.filter(p=>!p.position||perception.visibleTiles.some(t=>t.x===p.position!.x+1&&t.y===p.position!.y+1)),carried:physicalItems.carried,emptyPlotIds:garden.plots.filter(p=>p.stage==="empty"&&Math.abs(p.x-position.x)+Math.abs(p.y-position.y)===1).map(p=>p.id)};
    if(!urgentNeed){
      const nursery=nurseryOffers(baseMenu.nursery);
      for(const action of nurseryActions)if(nursery[action].length)baseMenu.tools.push(action);
      if(nearObject(position,"store_001")&&garden.inventoryUsed<garden.capacity){
        for(const item of ["plant_pot","trowel"] as const){
          if(garden.coins<itemDefinition(item).buyPrice||item==="trowel"&&garden.inventory.some(i=>i.kind==="trowel"))continue;
          if(!baseMenu.vendingItemIds.includes(item))baseMenu.vendingItemIds.push(item);
          if(!baseMenu.tools.includes("buy_item"))baseMenu.tools.push("buy_item");
        }
      }
    }
    const offers=physicalItemOffers(physicalItems);
    for(const action of physicalItemActions)if(offers[action].length&&(!urgentNeed||action==="drop_item"))baseMenu.tools.push(action);
  }
  if(env.DRAWING_PROGRAM_ENABLED==="true"&&baseMenu.tools.includes("draw_strokes")){
    baseMenu.drawingProgram=true;
    baseMenu.tools.push("draw_program");
  }
  if(worldEditing&&!pendingMessage){
    baseMenu.worldEditing={patchCount:wildflowers.patches.length,patchLimit:FLOWER_PATCH_LIMIT};
    if(!garden.inventory.some(i=>i.kind==="trowel")){
      if(nearObject(position,"store_001")){
        if(!baseMenu.tools.includes("buy_item"))baseMenu.tools.push("buy_item");
        if(!baseMenu.vendingItemIds.includes("trowel"))baseMenu.vendingItemIds.push("trowel");
      }
    }else{
      baseMenu.editFlowerPatchIds=editablePatchIds(position,wildflowers.patches);
      baseMenu.editFlowerDirections=openGardenDirections(position,wildflowers.patches,flowerObstacles);
      if(baseMenu.editFlowerPatchIds.length)baseMenu.tools.push("edit_wildflower_patch");
    }
  }
  if(!pendingMessage){
    const dryTargets=dryPlots.map(p=>p.id).join(", ");
    const routeToWell=besideWell?"":baseMenu.travelObjectIds?.includes("well_001")
      ?"Travel to well_001, then ":"Reach the well, then ";
    if(dryPlots.length&&waterUnits<=0){
      baseMenu.wateringHint=dryTargets+": "+(can
        ?"can empty. "+(besideWell?"Use fill_can.":routeToWell+"use fill_can.")
        :"no can. "+(besideWell?"Use take_can, then fill_can.":routeToWell+"take and fill the can."));
    }else if(!dryPlots.length){
      const growing=localPlots.filter(p=>p.stage==="growing");
      if(growing.length)baseMenu.wateringHint=growing.map(p=>p.id).join(", ")+": already watered; harvest when ready.";
    }
  }
  if(flowerPickBagBlocked&&!pendingMessage)baseMenu.flowerPickBagBlocked=true;
  if(!allowRest)baseMenu.restDisabled=true;
  if(!allowDocuments){baseMenu.documentsDisabled=true;baseMenu.tools=baseMenu.tools.filter(t=>!documentAction(t));}
  if(timedRest&&!pendingMessage&&!baseMenu.restAtNook){
    baseMenu.restAnywhere=true;
    baseMenu.tools.push("rest");
  }
  if(!pendingMessage&&edibleItems.length){
    baseMenu.edibleItems=edibleItems;
    if(!baseMenu.tools.includes("eat_item"))baseMenu.tools.push("eat_item");
  }
  const planMenu=markerEnabled
    ?withMarkerMenu(baseMenu,marker,position,wildflowers.patches.some(p=>p.x===position.x&&p.y===position.y)||pots.some(p=>p.position?.x===position.x&&p.position?.y===position.y))
    :baseMenu;
  const galleryMenu=withGalleryChoices(planMenu,pendingMessage?[]:await listGalleryChoices(env.DB,position));
  const socialMenu=withSocialDraft(galleryMenu,env.SOCIAL_DRAFTS_ENABLED==="true"&&!pendingMessage&&state.lastSocialDraftDay!==day(now)
    ? sketchbook.drawings.filter(d=>d.status==="finished"&&d.stroke_count>0).slice(0,8).map(d=>d.id):undefined);
  const terminalAvailable=env.TERMINAL_ENABLED==="true"&&!!env.WORKSHOP_WRITER&&
    !pendingMessage&&!urgentNeed;
  const menu=withTerminalAction(socialMenu,position,terminalAvailable);
  const previousHourlyGoal=state.hourlyPlanning?.status==="active"?state.hourlyPlanning.selected?.goal:undefined;
  let artifactRecall:WebsiteRecall[]|undefined;
  // Cache only within this tick. No unbounded cross-tick catalogue reads.
  const recallArtifacts=async(goal:string|null|undefined,planner=false)=>recallWebsiteArtifacts(env,artifactFocus(state.currentGoal,goal,history,projects,planner)).catch(()=>[]);

  if(env.WEBSITE_PROJECTS_ENABLED==="true"&&env.ARCHIVES&&menu.tools.includes(TERMINAL_ACTION)){
    menu.websiteProjects=true;
    menu.websitePublishing=env.WEBSITE_PUBLISH_ENABLED==="true";
    menu.tools.push(WEBSITE_ACTION);
    menu.websiteResult=await readWebsiteResult(env,state.lastTick);
    if(websiteLifecycleEnabled(env)){
      try{
        // The Terminal session is independent of hourly goals. Critical needs and visitors
        // temporarily suspend it; normal choices resume only on explicit exit.
        menu.websiteInteraction=await websiteInteraction(env,now);
        if(!menu.websiteInteraction)artifactRecall=await recallArtifacts(previousHourlyGoal);
        menu.websiteCard=await websitePlannerCard(env,now,artifactRecall);
        if(!menu.websiteCard)throw Error("Website catalogue unavailable");
        if(menu.websiteInteraction)menu.tools=[WEBSITE_ACTION];
      }catch{
        // Missing migrations or private state must not stop ordinary garden life
        // or allow an untracked website write. Fail closed on website actions.
        console.warn("NIMO_WEBSITE_WORKSPACE_UNAVAILABLE");
        menu.tools=menu.tools.filter(tool=>tool!==WEBSITE_ACTION&&tool!==TERMINAL_ACTION);
        menu.websiteCard=undefined;menu.websiteInteraction=undefined;menu.websiteProjects=false;
      }
    }
  }
  const atUtilityTerminal=isByUtilityTerminal(position);
  const livePlanner=!experiment&&(env.HOURLY_PURSUIT_ENABLED==="true"||state.hourlyPlanning?.status==="active"||state.hourlyPlanning?.status==="deferred");
  const utilityActor=!menu.websiteInteraction&&!pendingMessage&&!urgentNeed;
  // Read the bounded registry/allowance once for both the planner and actor.
  // The execution preflight still rechecks authoritative state and reserves atomically.
  const priorHourly=state.hourlyPlanning;
  const liveUtilityProjection=livePlanner&&(!priorHourly||now.getTime()>=priorHourly.expiresAt||
    priorHourly.status==="active"&&priorHourly.selected?.completionProof?.events.slice(priorHourly.receipts.length).some(utilityTarget));
  const utilityObservation=(!pendingMessage&&(utilityActor&&(env.CREATED_TOOLS_DRY_RUN!=="true"||atUtilityTerminal)||hourly||liveUtilityProjection))
    ?await observeUtilities(env.DB,env.CREATED_TOOLS_DRY_RUN==="true",env.CREATED_TOOLS_ENABLED==="true"&&!!env.UTILITY_LOADER,atUtilityTerminal,now)
      .catch(()=>{console.warn("NIMO_UTILITY_CATALOGUE_UNAVAILABLE");return undefined;}):undefined;
  const utilities=utilityPlannerCardFromObservation(utilityObservation);
  if(utilityObservation?.mode==="draft_only"&&utilityActor&&atUtilityTerminal){
    menu.createdTools=utilityObservation.rows;
    menu.utilityDryRun=true;
    menu.tools.push("manage_tool");
  }else if(utilityObservation?.mode==="execution"&&utilityActor){
    menu.createdTools=atUtilityTerminal?utilityObservation.rows:utilityObservation.rows.filter(r=>r.registered);
    menu.utilityObservation=utilityObservation;
    const offers=utilityOffers(utilityObservation);
    if(offers.newId||offers.save.length||offers.test.length||offers.register.length||offers.unregister.length)menu.tools.push("manage_tool");
    if(offers.run.length)menu.tools.push("run_tool");
  }
  const allowTravel=pilot&&!menu.websiteInteraction&&!pendingMessage&&!urgentNeed&&env.ACTION_SEQUENCES==="true"&&
    env.INTEGRATED_ACTION_QUEUE==="true"&&env.COMPACT_CONTEXT==="true"&&
    env.INTENTION_PROGRESS==="true"&&env.STRUCTURED_THINKING==="true"&&env.EVIDENCE_IDS_IN_CONTEXT==="true";
  const stockedTrees=new Set<string>();
  if(allowTravel&&food.trees.some(t=>(t.last_seen_stock??0)>0)){
    const rows=await env.DB.prepare("SELECT id FROM world_food_trees WHERE stock>0 AND last_seen_stock>0 LIMIT 32").all<{id:string}>();
    for(const row of rows.results)stockedTrees.add(row.id);
  }
  const travel=allowTravel?travelOptions({menu,perception,garden,vending,food,sketchbook,terminalAvailable,stockedTrees,
    oracleBlocker:oracleIsBusy?"busy or unavailable":!managedOracle&&oracleRemainingToday===0?"daily limit reached":
      !freeOracle&&vending.coins<ORACLE_COST?"coins short "+(ORACLE_COST-vending.coins):null,
  }):undefined;
  let insertedDestination:string|undefined;
  let d: ModelDecision;
  let usage:Record<string,number>|null=null;
  let modelTrace:number|undefined;
  let carrySequence:ActionSequence|undefined;
  let pickedFruitToEat:number|undefined;
  const hourlyContext=()=>({
    at:now.toISOString(),adaptivePursuitContext:env.ADAPTIVE_PURSUIT_CONTEXT==="true",websiteStableGoals:websiteStableGoalsEnabled(env),priorGoal:state.currentGoal,utilities,fullness:Math.round(100*fullnessFromHunger(state.emotions.hunger)),
    position:displayPoint(position),objects,perception:flowerPerception,tools:state.tools,menu,
    food,garden,vending,wildflowers,projects,workspace,documentsDisabled:!allowDocuments,
    sketchbook:{owned:sketchbook.owned,displayedId:sketchbook.displayedId,active:sketchbook.active?{id:sketchbook.active.id,title:sketchbook.active.title,intention:sketchbook.active.intention,marks:sketchbook.active.stroke_count}:null,
      drawings:sketchbook.drawings.slice(0,15).map(d=>({id:d.id,title:d.title,status:d.status}))},
    oracle:oracleHistory.map(q=>({id:q.id,question:q.question,status:q.status})),
    memories:selectRelevantMemories(longTermMemories,{
      goal:[state.currentGoal,...projects.filter(p=>p.status==="active").map(p=>p.next_step??p.objective)].filter(Boolean).join(" ")||null,
      activity:state.currentActivity,visibleObjectIds:perception.visibleObjects.map(o=>o.id),
      availableActions:menu.tools,carriedFruits:food.inventory.map(i=>i.fruit),
      carriedItems:garden.inventory.map(i=>i.kind),urgentNeed,
      needs:fullnessFromHunger(state.emotions.hunger)<0.65?["fullness"]:[],
    },12),history,
  });
  const hourlySelection:HourlyResult|undefined=!pendingMessage
    ? hourly?await hourly({...hourlyContext(),history:await withReceiptEntities(env.DB,history,websiteStableGoalsEnabled(env)),websites:await websitePlannerCard(env,now,await recallArtifacts(previousHourlyGoal,true))},now)
      : livePlanner?await liveHourly(env,state,leaseUntil,hourlyContext(),now):undefined
    :undefined;
  if(hourlySelection?.lostLease)return {status:"already_claimed"};
  // Give the planner its own lease rather than stacking two paid calls.
  if(hourlySelection?.attempted){
    await releaseDecisionSlot();
    return {status:"hourly_planned"};
  }
  if(hourlySelection?.rotated){
    // Persist the retirement before asking the actor. A failed actor response
    // must not resurrect the old goal on the next tick of the replay.
    const reset=await env.DB.prepare("UPDATE world SET state=json_remove(json_set(state,'$.currentGoal',json('null'),'$.boundedGoal',json('null')),'$.intentionProgress','$.pendingActionResolution') WHERE id=1 AND next_tick=?")
      .bind(leaseUntil).run();
    if(reset.meta.changes!==1)return {status:"already_claimed"};
    state.currentGoal=null;state.boundedGoal=null;delete state.intentionProgress;delete state.pendingActionResolution;
  }
  const queued=state.actionSequence;
  const wateredQueueTarget=queued?alreadyWateredQueueTarget(queued,garden.plots):undefined;
  // Claim a saved step at most once. A crash drops the plan rather than replaying
  // an action whose side effects may already have committed.
  if(queued){
    const popped=await env.DB.prepare("UPDATE world SET state=json_remove(state,'$.actionSequence') WHERE id=1 AND next_tick=?")
      .bind(leaseUntil).run();
    if(popped.meta.changes!==1)return {status:"already_claimed"};
    delete state.actionSequence;
  }
  if(queued&&!menu.websiteInteraction&&!wateredQueueTarget&&!state.pendingActionResolution&&!hourlySelection?.rotated&&env.ACTION_SEQUENCES==="true"&&!pendingMessage&&(!queued.integrated||env.INTEGRATED_ACTION_QUEUE==="true")&&
    canContinueSequence(queued,menu,now.getTime(),Boolean(urgentNeed))&&
    (!queued.travelIntent||travel?.stillAvailable(queued.remaining[0]))){
    d=actionDecision(queued.remaining[0],state.currentGoal);
    if(queued.travelIntent)d.intentDisposition=queued.travelIntent;
    if(pilotPacing&&queued.modelNotBefore)nextPaidAt=queued.modelNotBefore;
    pickedFruitToEat=queued.nextPickedFruitId;
    carrySequence={...queued,nextPickedFruitId:undefined,remaining:queued.remaining.slice(1)};
  } else {
    if(queued&&env.ACTION_SEQUENCES==="true"&&!pendingMessage){
      const content=hourlySelection?.rotated?(hourlySelection.completed?"Plan stopped: hourly pursuit completed.":hourlySelection.deferred?"Plan stopped: hourly pursuit temporarily unavailable.":"Plan stopped: hourly pursuit renewed."):queued.integrated&&env.INTEGRATED_ACTION_QUEUE!=="true"?"Plan stopped: integrated queue is disabled."
        :urgentNeed&&!queued.criticalAtStart?"Plan stopped: a need became critical."
        :now.getTime()>queued.expiresAt?"Plan stopped: the remaining steps expired."
        :wateredQueueTarget?"Plan stopped: "+wateredQueueTarget+" is already watered."
        :"Plan stopped: "+(queued.remaining[0]?.name??"next step")+" is no longer available.";
      const id=await log(env.DB,"tool",content,"PLAN_STOPPED");
      history.unshift({id,kind:"tool",created_at:now.toISOString(),content,action:"PLAN_STOPPED"});
    }
    // Faster action timing must never make another paid decision eligible early.
    if(!experiment&&!hourlySelection?.rotated&&queued?.modelNotBefore&&queued.modelNotBefore>now.getTime()){
      await releaseDecisionSlot(queued.modelNotBefore);
      return {status:"not_due"};
    }
    // Reserve quota *before* the model call, including failures.
    await env.DB.prepare("INSERT INTO decisions(day,created_at) VALUES(?,?)")
      .bind(day(now), now.toISOString()).run();
    // Record the exact model used for each new decision so exported histories
    // can distinguish model changes. Earlier records cannot be retroactively tagged.
    modelTrace=await startTrace(env.DB,"decide",
      pendingMessage ? "LLM deciding reply to visitor" : "LLM deciding next action",
      {model:env.OPENAI_MODEL || "gpt-6-luna"});
    const invitation=!experiment&&!urgentNeed&&menu.tools.includes(DRAFT_ACTION)
      ?dueSocialDraftInvitation(now,state.lastSocialInvitationDay):undefined;
    let sentRequest:unknown=null;
    let dispatchedModel=env.OPENAI_MODEL || "gpt-6-luna";
    let cachedWorldPrompt=false;
    let requestCapturedAt=now.toISOString();
    // One R2 write per model attempt, including malformed/failed responses.
    // The existing action_trace UPDATE retains its original D1 write count.
    const archiveDecision=async(outcome:DecisionInputAudit["outcome"]):Promise<string|null>=>{
      if(sentRequest===null)return null;
      try {
        return await saveDecisionInputAudit(env.ARCHIVES,{
          format:"nimo-decision-input-v1",traceId:modelTrace!,capturedAt:requestCapturedAt,
          request:sentRequest,outcome,
        });
      }catch(error){
        // Observability must never block Nimo's decision or distort its outcome.
        console.error("Decision R2 audit unavailable",error);
        return null;
      }
    };
    try {
      // Ordinary decisions receive relevant artifacts away from Terminal too.
      // Keep visitor replies, critical needs and the active drawing workspace
      // lean. A queued action does not need a recall lookup.
      if(!pendingMessage&&!urgentNeed&&!menu.websiteCard&&!sketchbook.active)
        artifactRecall=await recallArtifacts(hourlySelection?.pursuit?.goal);
      d=await decide(env,{artifactRecall,experimentalGoalReview,hourlyPursuit:hourlySelection?.pursuit,deferredUtilities:hourlySelection?.deferredUtilities,
        travel,state,history,workspace,perception:flowerPerception,memory,objects,pendingMessage,priority,menu,
        food,rate,vending,garden,knownObjectIds:seenObjectIds,longTermMemories,urgentNeed,projects,creatorRequests,
        sketchbook,oracleHistory,oracleEncounter,socialDraftInvitation:Boolean(invitation),
      },{
        onUsage:value=>{usage=value;},
        onRequest:value=>{sentRequest=value;requestCapturedAt=new Date().toISOString();
          if(value&&typeof value==="object"){
            if("model" in value&&typeof value.model==="string")dispatchedModel=value.model;
            cachedWorldPrompt="prompt_cache_options" in value;
          }},
      });
    }catch(error) {
      // Only an actual model/validation failure belongs in this handler.
      // A later trace-persistence error must never overwrite a selected R2
      // decision with a spurious model failure.
      if(error instanceof BudgetBlocked){
        await finishTrace(env.DB,modelTrace,"failed",error.message,cachedWorldPrompt?{promptVersion:"generic-v1",...(env.LEAN_DECISION_CONTEXT==="true"?{contextVersion:"lean-v1"}:{}),...(env.COMPACT_SPATIAL_CONTEXT==="true"?{spatialVersion:"compact-v1"}:{}),reasonCode:"budget_blocked"}:undefined);
        const retryAt=error.retryAt??new Date(Date.now()+3600000).toISOString();
        const goToBench=!experiment&&error.status==="exhausted";
        const pause:BudgetPause={startedAt:paused?.startedAt??now.toISOString(),retryAt,status:error.status,
          ...(goToBench?{benchRest:"pending"}:{})};
        // Preserve lastTick as the last successful decision; freeze needs during the pause.
        const stored=await env.DB.prepare("UPDATE world SET state=json_set(state,'$.budgetPause',json(?)),next_tick=? WHERE id=1 AND next_tick=?")
          .bind(JSON.stringify(pause),retryAt,leaseUntil).run();
        return {status:goToBench&&stored.meta.changes===1?"action_in_progress":"budget_wait"};
      }
      // Budget-blocked calls above never consumed the invitation. Other
      // dispatched attempts count even if the model response was unusable.
      invitedDay=sentRequest===null?undefined:invitation;
      const message=safeSketchRejectionMessage(error)??(menu.tools.includes(DRAFT_ACTION)
        ? "Model decision failed (private draft option was offered)"
        : menu.tools.includes(PROPOSE_MARKER) ? "Model decision failed (private marker proposal option was offered)"
        : error instanceof Error ? error.message : String(error));
      const reasonCode=failureReason(error);
      const diagnostic=failureDiagnostic(error);
      if(pilot||env.REPLAY_TRACE==="true")console.log("NIMO_PILOT_REJECTION",JSON.stringify({at:now.toISOString(),reasonCode,...diagnostic}));
      const auditKey=await archiveDecision({status:"failed",error:message.slice(0,1600),reasonCode,...(diagnostic?{diagnostic}:{})});
      try {
        await finishTrace(env.DB,modelTrace,"failed",message,
          {model:dispatchedModel,usage,reasonCode,...(state.retryOfferedActions&&cachedWorldPrompt?{offeredActionRecovery:true}:{}),...(cachedWorldPrompt?{promptVersion:"generic-v1",...(env.LEAN_DECISION_CONTEXT==="true"?{contextVersion:"lean-v1"}:{}),...(env.COMPACT_SPATIAL_CONTEXT==="true"?{spatialVersion:"compact-v1"}:{})}:{}),...diagnostic,...(invitedDay?{socialDraftInvitationDay:invitedDay}:{}),...(auditKey?{decisionAuditKey:auditKey}:{})});
      }catch(traceError){
        console.error("Failed to persist model-error trace",traceError);
      }
      await log(env.DB, "system", journalDecisionFailure(`Decision failed: ${message}`,diagnostic), "ERROR");
      // One rejection earns a constrained retry on the next normal decision.
      // No immediate model call and no persistent narrowing after success.
      if(cachedWorldPrompt&&!pendingMessage&&diagnostic){
        await env.DB.prepare("UPDATE world SET state=json_set(state,'$.retryOfferedActions',json('true'),'$.lastDecisionRejection',json(?)) WHERE id=1 AND next_tick=?")
          .bind(JSON.stringify(diagnostic),leaseUntil).run();
      }
      await releaseDecisionSlot();
      return { status: "model_error" };
    }
    // Model selection is now final. Archive it once; a failed D1 trace update
    // cannot change the archived outcome or prevent the chosen action running.
    const draftSelected=d.toolCall?.name===DRAFT_ACTION;
    const loggedTool=draftSelected||d.toolCall?.name===TERMINAL_ACTION||d.toolCall?.name===WEBSITE_ACTION||d.toolCall?.name==="manage_tool"||d.toolCall?.name===PROPOSE_MARKER?{name:d.toolCall!.name}:d.toolCall?.name==="draw_program"?{name:d.toolCall.name,sketchId:d.toolCall.sketchId,group:d.toolCall.group}:d.toolCall;
    invitedDay=invitation;
    const queueDiagnostic={...(d.sequenceTailDropped?{sequenceTailDropped:d.sequenceTailDropped}:{}),
      ...(d.goalReview?.dropped?{goalReviewDropped:d.goalReview.dropped}:{}),
      ...(d.goalReview?.assessment?{goalAssessment:d.goalReview.assessment.status,goalAssessmentCitations:d.goalReview.assessment.evidenceIds.length}:{})};
    const auditKey=await archiveDecision({status:"selected",decision:draftSelected||d.toolCall?.name===TERMINAL_ACTION||d.toolCall?.name===WEBSITE_ACTION||d.toolCall?.name==="manage_tool"||d.toolCall?.name===PROPOSE_MARKER||d.toolCall?.name==="draw_program"?{...d,toolCall:loggedTool}:d});
    try {
      await finishTrace(env.DB,modelTrace,"completed",
        `Selected ${d.action}${d.toolCall ? " / "+d.toolCall.name : ""}`,
        {model:dispatchedModel,usage,...(state.retryOfferedActions&&cachedWorldPrompt?{offeredActionRecovery:true}:{}),...(cachedWorldPrompt?{promptVersion:"generic-v1",...(env.LEAN_DECISION_CONTEXT==="true"?{contextVersion:"lean-v1"}:{}),...(env.COMPACT_SPATIAL_CONTEXT==="true"?{spatialVersion:"compact-v1"}:{})}:{}),...queueDiagnostic,...(invitedDay?{socialDraftInvitationDay:invitedDay}:{}),...(d.sequenceTail?.length?{sequenceLength:1+d.sequenceTail.length}:{}),...(auditKey?{decisionAuditKey:auditKey}:{})});
    }catch(traceError){
      console.error("Failed to persist selected-decision trace",traceError);
    }
    insertedDestination=d.toolCall&&travel?travel.destination(d.toolCall):undefined;
    if(insertedDestination&&d.toolCall){
      carrySequence={...beginActionSequence([d.toolCall],now.getTime(),false),integrated:true,
        travelIntent:d.intentDisposition==="complete"?"complete":"keep"};
      const abandon=d.intentDisposition==="abandon";
      d={...actionDecision({name:"travel_to_object",objectId:insertedDestination},d.goal),
        goalReview:d.goalReview,intentionUpdate:d.intentionUpdate,boundedGoalEnabled:d.boundedGoalEnabled,goalContract:d.goalContract};
      if(abandon)d.intentDisposition="abandon";
    }else if(d.sequenceTail?.length)carrySequence={
      ...beginActionSequence(d.sequenceTail,now.getTime(),Boolean(urgentNeed)),
      ...(env.INTEGRATED_ACTION_QUEUE==="true"?{integrated:true}:{}),
    };
  }
  const draftSelected=d.toolCall?.name===DRAFT_ACTION;
  const loggedTool=draftSelected||d.toolCall?.name===TERMINAL_ACTION||d.toolCall?.name===WEBSITE_ACTION||d.toolCall?.name==="manage_tool"||d.toolCall?.name===PROPOSE_MARKER?{name:d.toolCall!.name}:d.toolCall?.name==="draw_program"?{name:d.toolCall.name,sketchId:d.toolCall.sketchId,group:d.toolCall.group}:d.toolCall;
  // Enforce priority outside the LLM, so a prohibited repetitive action cannot execute.
  // Invalid proposals remain visible rather than being silently rewritten into other actions.
  const priorityTarget = d.toolCall?.name === "inspect"
    ? objectAt(destination(position,d.toolCall.direction))?.id ?? null : null;
  const priorityBlock = priorityBlockReason(priority,d.toolCall,priorityTarget);
  if (priorityBlock) {
    await log(env.DB,"system",`Priority gate blocked proposed action: ${priorityBlock}`,"PRIORITY_BLOCK");
    await releaseDecisionSlot();
    return {status:"priority_blocked"};
  }
  // A pause made while the model was thinking discards the result. An in-flight
  // request might still be billed; subsequent requests will not start.
  if (!(await isAwake(env.DB))) {
    await releaseDecisionSlot();
    return { status: "paused_during_decision" };
  }
  const decisionKey = `decision:${state.tickCount+1}`;
  const decisionFullness=Math.round(fullnessFromHunger(state.emotions.hunger)*100);
  const {toolOutcome,actionOutcome,verifiedExperience,noveltyEvidence,toolFailed,outcomeEventId,toolEventId,effect,newActionResolution,newSaleQuote,pickedFruit,flowerGoalTargets,plantedSeed,startedSketch,committedEvent,walkedSteps,drawMarks}=
    await executeAction(env,{d,state,position,perception:flowerPerception,menu,food,vending,rate,freeOracle,now,decisionKey,pickedFruitToEat,projects,hourlyGoal:hourlySelection?.pursuit?.goal,
      utilitySnapshot:!menu.utilityDryRun&&menu.createdTools!==undefined&&(d.toolCall?.name==="manage_tool"||d.toolCall?.name==="run_tool")
        ?worldApiSnapshot({fullness:fullnessFromHunger(state.emotions.hunger),position,now,garden,food,flowers:wildflowers,groundItems:flowerPerception.groundItems,pots:baseMenu.nursery?.pots,
          visibleTiles:perception.visibleTiles,shopInspected:vending.inspected}):undefined});
  if(insertedDestination&&!toolFailed&&outcomeEventId!==null){
    const purpose=carrySequence!.remaining[0].name.replaceAll("_"," ");
    await log(env.DB,"tool",`Travelled to ${insertedDestination} to ${purpose}.`,"TRAVEL_FOR_ACTION");
  }
  const called=d.toolCall;
  // The active page is unique. A gallery title is only an alias when it
  // identifies one known finished work, not another identically named page.
  const gallerySketch=called?.name==="hang_artwork"?menu.galleryChoices?.find(work=>work.id===called.sketchId):undefined;
  const sketchReceipt=startedSketch??(
    (called?.name==="draw_strokes"||called?.name==="draw_program"||called?.name==="finish_sketch")&&sketchbook.active?.id===called.sketchId
      ? {id:sketchbook.active.id,title:sketchbook.active.title}
      : gallerySketch?{id:gallerySketch.id,title:sketchbook.drawings.filter(work=>work.status==="finished"&&work.title===gallerySketch.title).length===1?gallerySketch.title:undefined}:undefined);
  // A newly numbered display title still fulfills the original create request.
  // Only the start receipt carries this alias; later actions match the pinned ID.
  const sketchTitleAliases=startedSketch&&called?.name==="start_sketch"&&called.title.trim()!==startedSketch.title?[called.title.trim()]:[];
  const goalTargets=pickedFruit?[pickedFruit.fruit,pickedFruit.treeId,...(pickedFruit.bonus&&!pickedFruit.bonus.ground?[pickedFruit.bonus.kind]:[])]:
    called?.name==="confirm_sale"&&menu.saleQuote?[menu.saleQuote.item]:
    called?.name==="sell_item"?[called.item]:
    (called?.name==="pick_flowers"||called?.name==="plant_wildflower_seed")?(flowerGoalTargets??[]):
    called&&"plotId" in called?[called.plotId,...(actionOutcome?.result==="applied"?[actionOutcome.target]:[]),...(called.name==="plant_seed"&&plantedSeed?[plantedSeed]:[])]:
    sketchReceipt?[String(sketchReceipt.id),...(sketchReceipt.title&&!/^\d+$/.test(sketchReceipt.title)?[sketchReceipt.title]:[]),...sketchTitleAliases]:
    called&&"sketchId" in called?[String(called.sketchId)]:
    called?.name===TERMINAL_ACTION?[called.slug]:
    called?.name==="eat_item"?[called.item]:
    called?.name==="eat_fruit"?[called.fruit]:
    called?.name==="buy_item"?[called.itemId]:
    called&&"patchId" in called?[called.patchId]:
    called&&"objectId" in called?[called.objectId]:
    verifiedExperience?.type==="inspection"?[verifiedExperience.subject]:[];
  const committedRefs=!toolFailed&&committedEvent&&!(called?.name==="finish_sketch"&&called.status!=="finished")
    ?receiptRefs(committedEvent,goalTargets,sketchReceipt):[];
  if(outcomeEventId!==null){
    const call=d.toolCall!;
    const subject=verifiedExperience && verifiedExperience.type!=="failure" ? verifiedExperience.subject
      : call.name==="confirm_sale" ? menu.saleQuote?.item??call.name
      : "plotId" in call ? call.plotId : "item" in call ? call.item
      : "itemId" in call ? call.itemId : "patchId" in call ? call.patchId : "sketchId" in call ? String(call.sketchId) : call.name;
    const outcome=verifiedExperience?.type==="eating"
      ? {...(isFruit(verifiedExperience.subject)?{fruit:verifiedExperience.subject}:{item:verifiedExperience.subject}),beforeFullness:100-verifiedExperience.before,
        afterFullness:100-verifiedExperience.after,censored:verifiedExperience.censored,
        needEffects:[{subjectId:(isFruit(verifiedExperience.subject)?"fruit:":"food:")+verifiedExperience.subject,metric:"fullness",
          before:100-verifiedExperience.before,after:100-verifiedExperience.after,
          censored:verifiedExperience.censored}] satisfies NeedEffect[],...(effect?{effect}:{})}
      : {observation:toolOutcome,failed:toolFailed,...(effect?{effect}:{})};
    await env.DB.prepare(`INSERT OR IGNORE INTO episodic_memory
      (event_id,decision_key,subject,context_json,outcome_json) VALUES(?,?,?,?,?)`)
      .bind(outcomeEventId,decisionKey,subject,JSON.stringify({position:displayPoint(position),intention:state.currentGoal,action:call.name}),JSON.stringify({...outcome,...(actionOutcome?{actionOutcome}:{}),...(committedRefs.length?{entities:committedRefs}:{}),...(sketchTitleAliases.length?{sketchTitleAliases}:{})})).run();
    if((env.ACTION_OUTCOME_RECORDING??env.ACTION_OUTCOME_MEMORY)==="true"&&actionOutcome){
      try{await rememberActionOutcome(env.DB,outcomeEventId,actionOutcome);}
      catch{console.warn("NIMO_ACTION_OUTCOME_WRITE_FAILED");}
    }
  }
  console.log("NIMO_DECISION_OUTCOME",JSON.stringify({decisionKey,action:d.action,tool:d.toolCall?.name??null,eventId:outcomeEventId,arguments:loggedTool??null,goal:d.goal??null,failed:toolFailed,outcome:toolOutcome?.slice(0,1000)??null,at:now.toISOString(), intention:state.currentGoal, fullness:decisionFullness, ...(curiosityEnabled?{curiosity:state.emotions.curiosity}:{}), usage,...(d.sequenceTailDropped?{sequenceTailDropped:d.sequenceTailDropped}:{}),...(carrySequence?{plannedRemaining:carrySequence.remaining.length,fromQueue:!!queued&&modelTrace===undefined}:{}), experience:verifiedExperience??null}));
  // Never allow experimental telemetry to interrupt Nimo's normal actions.
  // Records are persisted only AFTER verified outcomes, with idempotent keys.
  if(verifiedExperience) {
    try { await recordExperience(env.DB,decisionKey,verifiedExperience,outcomeEventId); }
    catch(e) { console.warn("Experience telemetry unavailable",e); }
  }
  if (!d.toolCall) {
    await recordReward(env.DB,decisionKey,d.action.toLowerCase(),
      d.action==="REPLY"&&pendingMessage?REWARD_POINTS.visitorReply:REWARD_POINTS.passive,
      d.action==="REPLY"&&pendingMessage?"Verified response to visitor":`${d.action}: no independently verified external outcome`);
    // A passive decision is already recorded below in the journal, so don't
    // write an additional start+finish pair to action_trace for the same text.
    // Tool actions and the live model-decision trace remain visible.
  }
  const i = d.identityUpdate;
  const identity = state.identity;
  // Only acknowledge the reward batch observed before this decision.
  // An Oracle answer or journey that completes during the model call must
  // remain pending so its curiosity relief is not silently discarded.
  state.rewardCursor = lastRewardId;
  const chosen=choiceName(d.action,d.toolCall?.name);
  // Only verified outcomes can create novelty. Persist the exact milestone
  // keys so repeating a sale, note, drawing or garden step cannot farm relief.
  // Queued research and travel starts never count as discoveries.
  const novelty=d.action==="REPLY" || toolFailed || !curiosityEnabled
    ? {novelty:"none" as const,keys:state.curiosityNoveltyKeys??[]}
    : noveltyAssessment(noveltyEvidence,state.curiosityNoveltyKeys??[]);
  // Replies and failed actions cannot satisfy curiosity.
  const curiosity=d.action==="REPLY" || toolFailed || !curiosityEnabled ? null :
    curiosityStep(state.emotions.curiosity??0.35,actionHistory,chosen,
      {novelty:novelty.novelty});
  const enteredRest=timedRest&&!toolFailed&&d.toolCall?.name==="rest";
  const priorLook=state.interactionLook;
  const moved=effect?.kind==="position"&&effect.destination!=="already_there";
  const keepLook=!moved&&priorLook?.from.x===position.x&&priorLook.from.y===position.y?priorLook:undefined;
  const newLook=!toolFailed&&!newActionResolution&&toolEventId!==null
    ?interactionLook(d.toolCall,position,wildflowers.patches,garden.plots,marker?.approved_at?marker:null):undefined;
  const next: WorldState = {
    ...state, identity, saleQuote:newSaleQuote,
    pendingActionResolution:newActionResolution??(pendingMessage||urgentNeed?state.pendingActionResolution:undefined),
    ...(d.toolCall&&d.sequenceTail ? {lastActionPlan:{at:now.toISOString(),steps:[d.toolCall,...d.sequenceTail]}} : {}),
    ...(draftSelected&&!toolFailed?{lastSocialDraftDay:day(now)}:{}),
    ...(d.toolCall?.name===TERMINAL_ACTION?{lastTerminalAttemptDay:day(now),...(!toolFailed?{lastTerminalDraftDay:day(now)}:{})}:{}),
    ...(invitedDay?{lastSocialInvitationDay:invitedDay}:{}),
    emotions:curiosity?{...state.emotions,curiosity:curiosity.value}:state.emotions,
    ...(curiosityEnabled?{curiosityActionHistory:curiosity?.history??actionHistory,curiosityNoveltyKeys:novelty.keys}:{}),
    currentGoal: pendingMessage ? state.currentGoal : d.goal,
    currentActivity: enteredRest?"resting":pendingMessage||(timedRest&&toolFailed&&d.toolCall?.name==="rest") ? state.currentActivity : d.activity,
    interactionLook:newLook??keepLook,
    lastRestedAt: !toolFailed&&d.toolCall?.name==="rest" ? (!timedRest||menu.restAtNook?now.toISOString():null)
      : (d.toolCall&&!toolFailed?null:state.lastRestedAt??null),
    oracleNearbyLastDecision:pendingMessage?state.oracleNearbyLastDecision:oracleWithinReach,
    pendingIntent:nextVisitorIntent(state.pendingIntent,pendingMessage?.id??null,d.replyIntent,
      d.intentDisposition,!!d.toolCall&&!toolFailed&&!newActionResolution,now.toISOString()),
    tickCount: state.tickCount + 1, lastTick: now.toISOString(),
  };
  delete next.lastRestRecap;
  if(enteredRest)next.restPause=startRest(new Date(),menu.restAtNook);
  else delete next.restPause;
  if(spendsEnergy){
    const cost=workCost({action:d.toolCall?.name??d.action,event:committedEvent,failed:toolFailed,walkedSteps,drawMarks});
    next.emotions={...next.emotions,energy:Math.max(0,next.emotions.energy-cost)};
  }
  // A journal entry is its own committed writing receipt, not a verified
  // external outcome. Write once before evaluating goal evidence (like tools).
  const journalEventId=!pendingMessage&&d.action==="WRITE_JOURNAL"
    ?await log(env.DB,"thought",d.monologue,"WRITE_JOURNAL"):null;
  let boundedUpdate=d.intentionUpdate;
  let boundedResolved=false;
  // Queued steps share the persisted contract, not the original model reply.
  const hasBoundedGoal=!!state.boundedGoal&&state.boundedGoal.goal===state.currentGoal;
  // Critical needs pause the deadline, not the verification of a committed
  // milestone. Only credit the existing, retained contract during that pause.
  const abandoningGoal=d.intentionUpdate?.operation==="abandon"||d.intentDisposition==="abandon";
  const creditExistingGoal=hasBoundedGoal&&next.currentGoal===state.currentGoal&&!abandoningGoal;
  if(!pendingMessage&&!experimentalGoalReview&&(!urgentNeed||creditExistingGoal)&&
    ((d.boundedGoalEnabled&&(d.goalContract||hasBoundedGoal))||
      (env.BOUNDED_GOALS==="true"&&queued&&hasBoundedGoal))){
    const originalContract=urgentNeed?undefined:d.goalContract;
    const boundContract=originalContract?.targets?{...originalContract,targets:bindRequirements(originalContract.outcomes.map((outcome,i)=>({action:milestones[outcome],contains:originalContract.targets![i]})),{sketchbook}).map(e=>e.contains)}:originalContract;
    const resolved=applyBoundedGoal({before:state.currentGoal,proposed:next.currentGoal,
      abandon:abandoningGoal,prior:state.boundedGoal,contract:boundContract,
      pauseStallClock:Boolean(urgentNeed),tick:next.tickCount,
      receipt:journalEventId!==null?{id:journalEventId,event:"WRITE_JOURNAL",position:displayPoint(position),journalText:d.monologue}:
         !toolFailed&&toolEventId!==null&&committedEvent&&
        !(d.toolCall?.name==="finish_sketch"&&d.toolCall.status!=="finished")
        ?{id:toolEventId,event:committedEvent,position:displayPoint(position),targets:goalTargets,entities:committedRefs,sketch:sketchReceipt}:undefined});
    next.currentGoal=resolved.goal;
    next.boundedGoal=resolved.active;
    boundedUpdate=d.intentionUpdate?.goal===next.currentGoal&&state.currentGoal!==next.currentGoal
      ?d.intentionUpdate:undefined;
    if(resolved.resolution){
      boundedResolved=true;
      next.lastBoundedGoal=resolved.resolution;
      const finished=resolved.resolution.status==="completed";
      boundedUpdate={operation:finished?"complete":"abandon",goal:null,
        reason:finished?"Recorded outcomes met the goal's stopping condition.":"No progress within the chosen turn limit.",
        evidenceEventIds:resolved.resolution.evidence};
    }
  }
  if(experimentalGoalReview&&(d.goalReview||(state as typeof state&{experimentGoalReview?:GoalReviewState}).experimentGoalReview?.completionReceipt)){
    const prior=(state as typeof state&{experimentGoalReview?:GoalReviewState}).experimentGoalReview;
    const completionReceipt=state.currentGoal===next.currentGoal?completionReceiptAfter(prior?.completionReceipt,
      d.goalReview?.deferCompletion===true,insertedDestination?carrySequence?.remaining[0]?.name:d.toolCall?.name,toolFailed,
      !insertedDestination&&!newSaleQuote&&d.toolCall?.name!=="ask_oracle"
        ?outcomeEventId??(d.toolCall?.name==="hang_artwork"?toolEventId:null):null,d.goalReview?.completionBasisIds):undefined;
    Object.assign(next,{experimentGoalReview:next.currentGoal?{
      criteria:d.goalReview?.criteria??(state.currentGoal===next.currentGoal?prior?.criteria??null:null),
      reviewedAt:d.goalReview?.assessment||state.currentGoal!==next.currentGoal ? state.tickCount : prior?.reviewedAt??state.tickCount,
      lastAssessment:state.currentGoal===next.currentGoal?d.goalReview?.assessment??prior?.lastAssessment??null:null,
      completionReceipt,
    }:null});
  }
  if(env.INTENTION_PROGRESS==="true"){
    const prior=progressAt(state.intentionProgress,state.currentGoal,state.tickCount,history);
    const outcomeStatus=toolFailed?"failed"
      : (effect?.kind==="inspection"&&effect.comparison==="unchanged")||
        (effect?.kind==="position"&&effect.destination==="already_there")?"unchanged"
      : (d.toolCall?.name==="travel_to"&&!effect)||d.toolCall?.name==="ask_oracle"||newSaleQuote||newActionResolution?"pending"
      : outcomeEventId!==null?"observed":"unverified";
    next.intentionProgress=recordProgress(prior,state.currentGoal,next.currentGoal,next.tickCount,
      journalEventId!==null?{action:"write_journal",status:"observed",eventId:journalEventId,outcome:"A separate journal entry was saved."}:
      d.toolCall?{action:d.toolCall.name,status:outcomeStatus,eventId:toolEventId,outcome:toolOutcome?.slice(0,160)??null,...(effect?{effect}:{})}:null,
      boundedUpdate);
    console.log("NIMO_INTENTION_PROGRESS",JSON.stringify({decisionKey,before:state.currentGoal,after:next.currentGoal,
      update:boundedUpdate??null,newestAttempt:d.toolCall?next.intentionProgress.attempts.at(-1):null}));
  }
  // A quantity quote is not a sale. Only carry an explicit matching
  // confirmation into that dialogue; otherwise return control to Nimo.
  const nextStep=carrySequence?.remaining[0];
  let pickMatches=true;
  if(!toolFailed&&carrySequence?.integrated&&d.toolCall?.name==="pick_fruit"&&(nextStep?.name==="eat_item"||nextStep?.name==="eat_fruit")){
    const inventoryId=pickedFruit?.inventoryId;
    pickMatches=pickedFruit?.fruit===(nextStep.name==="eat_item"?nextStep.item:nextStep.fruit)&&typeof inventoryId==="number"&&Number.isSafeInteger(inventoryId)&&inventoryId>0
      &&!food.inventory.some(item=>item.id===inventoryId);
    if(pickMatches)carrySequence={...carrySequence,nextPickedFruitId:inventoryId!};
    else await log(env.DB,"tool","Plan stopped: the pick did not confirm the selected fruit for the meal.","PLAN_STOPPED");
  }
  const mayCarry=newSaleQuote
    ?nextStep?.name==="confirm_sale"&&nextStep.quantity<=newSaleQuote.max
    :outcomeEventId!==null&&nextStep?.name!=="confirm_sale";
  if(!newActionResolution&&!enteredRest&&!boundedResolved&&!toolFailed&&(!d.goalReview?.deferCompletion||Boolean(insertedDestination))&&pickMatches&&mayCarry&&nextStep&&await isAwake(env.DB))next.actionSequence=carrySequence;
  if(fastQueue&&next.actionSequence){
    next.actionSequence={...next.actionSequence,modelNotBefore:Math.max(nextPaidAt,Date.now() + DECISION_INTERVAL_MS)};
  }
  // Persist aggregate evidence with the normal state save, without extra writes.
  if(queued&&modelTrace===undefined&&d.toolCall&&!toolFailed&&outcomeEventId!==null){
    const previous=state.actionQueueStats;
    next.actionQueueStats={
      queuedCompleted:(previous?.queuedCompleted??0)+1,
      threeCompleted:(previous?.threeCompleted??0)+(queued.length===3&&queued.remaining.length===1&&!newSaleQuote?1:0),
      lastAction:d.toolCall.name,at:now.toISOString(),
    };
  }
  delete (next as BudgetWorldState).budgetPause;
  if(modelTrace!==undefined&&!pendingMessage){delete next.retryOfferedActions;delete next.lastDecisionRejection;}
  const saved=JSON.stringify(next);
  if (d.reflectionCommitment) {
    const committed=await persistReflection(env.DB,saved,leaseUntil,state.tickCount,d.reflectionCommitment.project);
    if (!committed) {
      await releaseDecisionSlot();
      return {status:"already_claimed"};
    }
    console.log("NIMO_REFLECTION_COMMITTED",JSON.stringify({decisionKey,goal:next.currentGoal,project:d.reflectionCommitment.project?.kind??null}));
  } else if(next.actionSequence||next.pendingActionResolution){
    await env.DB.prepare(`UPDATE world SET state=CASE
      WHEN (SELECT autonomous_enabled FROM world_control WHERE id=1)=1 THEN ?
      ELSE json_remove(?,'$.actionSequence','$.pendingActionResolution') END WHERE id=1`).bind(saved,saved).run();
  } else await env.DB.prepare("UPDATE world SET state=? WHERE id=1").bind(saved).run();
  if(oracleEncounter.invitation && !pendingMessage){
    await log(env.DB,"world",oracleEncounter.invitation,"ORACLE_WHISPER");
  }
  if (pendingMessage) {
    // Reply marker also serves as the persistent acknowledgement for this exact event.
    // Subsequent decisions can reliably find the next unanswered visitor message.
    await log(env.DB, "reply", d.monologue, `REPLY_TO:${pendingMessage.id}`);
    if(d.replyIntent)await log(env.DB,"tool",
      "Nimo accepted visitor request #"+pendingMessage.id+": "+d.replyIntent,"INTENT_ACCEPTED");
  } else if (d.action==="THINK"&&d.structuredThought&&modelTrace!==undefined) {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO events(kind,content,action) VALUES('thought',?,'THINK')").bind(d.monologue),
      env.DB.prepare("INSERT INTO structured_thoughts(event_id,trace_id,thought_json) VALUES(last_insert_rowid(),?,?)")
        .bind(modelTrace,JSON.stringify(d.structuredThought)),
    ]);
    const event=await env.DB.prepare("SELECT event_id AS id FROM structured_thoughts WHERE trace_id=?").bind(modelTrace).first<{id:number}>();
    console.log("NIMO_STRUCTURED_THOUGHT",JSON.stringify({decisionKey,eventId:event?.id,...d.structuredThought}));
  } else if (d.action!=="ACT"&&journalEventId===null) {
    const eventId=await log(env.DB, d.action==="REQUEST"?"request":"thought", d.monologue,
      d.intentionUpdate ? INTENTION_RATIONALE : d.action);
    if(d.action==="REQUEST"){
      try{await recordCreatorRequest(env.DB,eventId,d.monologue);}
      catch(e){console.error("Request inbox indexing failed",e);}
    }
  }
  if (identity !== state.identity) await log(env.DB, "identity", `Self-description revised: ${identity}. Evidence: ${i?.evidence}`, "REMEMBER");
  // Keep isolated experiment behaviour. Live reviews run on their own cron,
  // not inside a decision or while holding its lock.
  if(env.MEMORY_CONSOLIDATION_ENABLED==="true" && env.API_BUDGET_ENABLED!=="true"){
    await consolidatePersonalExperiences(env).catch(error=>console.error("Personal memory consolidation unavailable",error));
  }
  if(pilot||env.REPLAY_TRACE==="true")console.log("NIMO_PILOT_STEP",JSON.stringify({
    at:now.toISOString(),action:d.toolCall?.name??d.action,accepted:!toolFailed,
    queued:modelTrace===undefined,insertedTravel:!!insertedDestination,
    catalogue:!!travel&&modelTrace!==undefined,
  }));
  const queuedNext=fastQueue&&!!next.actionSequence;
  if(queuedNext)await releaseDecisionSlot(Date.now()+QUEUED_STEP_INTERVAL_MS);
  else await releaseDecisionSlot();
  return { status: "ok", tickCount: next.tickCount, action: d.action, toolOutcome, ...(queuedNext?{queuedNext}: {}) };
}


