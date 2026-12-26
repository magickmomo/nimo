import {gardenMapForParcels} from "../../../shared/world-model/land-parcels";
import {readLand} from "./land";
import {documentAction} from "../workspace/document-policy";
import {readMarker,visibleMarker} from "./discovery-marker";
import { AVAILABLE_TOOLS } from "./available-tools";
import { getWorld } from "./read-world";
import { getPosition } from "./position";
import { environmentMemory } from "./environment-memory";
import { autonomousEnabled, manualAutonomousEnabled } from "./world-control";
import { readGardenMilestone } from "../journal/garden-highlight";
import { publicEvents } from "../journal/events";
import { foodView } from "../food";
import { galleryWallSnapshot } from "../gallery-wall";
import { gardenSnapshot } from "../garden";
import { journeySnapshot } from "../journeys";
import { objectMemory } from "../memory";
import { scheduledAsleep } from "../sleep-schedule";
import { vendingSnapshot } from "../vending";
import { wildflowerSnapshot } from "../wildflowers";

export async function publicWorldSnapshot(db:D1Database,cached?:Record<string,unknown>,markerEnabled=false,terminalEnabled=false,allowRest=true,suppliedWorld?:Awaited<ReturnType<typeof getWorld>>,allowDocuments=true,worldEditing=false,landExpansion=false) {
  const world=suppliedWorld??await getWorld(db);
  const land=await readLand(db);
  world.state={...world.state,tools:AVAILABLE_TOOLS.filter(tool=>(allowRest||tool!=="rest")&&(allowDocuments||!documentAction(tool))&&(worldEditing||tool!=="edit_wildflower_patch"))};
  if(landExpansion&&!land.length)world.state.tools=[...world.state.tools,"acquire_land"];
  delete world.state.lastSocialInvitationDay;
  delete world.state.lastDecisionRejection;
  delete world.state.hourlyPlanning;
  const savedTerminalToday=world.state.lastTerminalDraftDay===new Date().toISOString().slice(0,10);
  const usedTerminalToday=world.state.lastTerminalAttemptDay===new Date().toISOString().slice(0,10);
  delete world.state.lastTerminalDraftDay;
  delete world.state.lastTerminalAttemptDay;
  delete world.state.saleQuote;
  delete world.state.pendingActionResolution;
  delete world.state.actionSequence;
  delete world.state.lastActionPlan;
  delete world.state.actionQueueStats;
  return {
    ...(markerEnabled?{discoveryMarker:visibleMarker(await readMarker(db))}:{}),
    terminal:{enabled:terminalEnabled,savedToday:savedTerminalToday,usedToday:usedTerminalToday},
    world,events:await publicEvents(db),position:await getPosition(db),
    galleryWall:await galleryWallSnapshot(db),
    gardenMilestone:cached ? cached.gardenMilestone??null : await readGardenMilestone(db),
    journey:await journeySnapshot(db),environmentMemory:cached?.environmentMemory??await environmentMemory(db),
    objects:await objectMemory(db,gardenMapForParcels(land)),food:await foodView(db),
    vending:await vendingSnapshot(db),garden:await gardenSnapshot(db),
    wildflowers:await wildflowerSnapshot(db),
    land,
    autonomousEnabled:await autonomousEnabled(db),
    manualAutonomousEnabled:await manualAutonomousEnabled(db),
    scheduledAsleep:scheduledAsleep(new Date()),
  };
}
