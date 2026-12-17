import {stillOnBench} from "../turn/seated-rest";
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

export async function publicWorldSnapshot(db:D1Database,cached?:Record<string,unknown>,markerEnabled=false,terminalEnabled=false,seatEnabled=false):Promise<Record<string,unknown>> {
  const world=await getWorld(db);
  world.state={...world.state,tools:[...AVAILABLE_TOOLS]};
  delete world.state.lastSocialInvitationDay;
  const savedTerminalToday=world.state.lastTerminalDraftDay===new Date().toISOString().slice(0,10);
  const usedTerminalToday=world.state.lastTerminalAttemptDay===new Date().toISOString().slice(0,10);
  delete world.state.lastTerminalDraftDay;
  delete world.state.lastTerminalAttemptDay;
  delete world.state.saleQuote;
  delete world.state.actionSequence;
  delete world.state.lastActionPlan;
  delete world.state.actionQueueStats;
  const position=await getPosition(db);
  const voluntaryBenchRest=seatEnabled&&stillOnBench(world.state.benchSeat,position);
  delete world.state.benchSeat;
  return {
    ...(voluntaryBenchRest?{voluntaryBenchRest:true}:{}),
    ...(markerEnabled?{discoveryMarker:visibleMarker(await readMarker(db))}:{}),
    terminal:{enabled:terminalEnabled,savedToday:savedTerminalToday,usedToday:usedTerminalToday},
    world,events:await publicEvents(db),position,
    galleryWall:await galleryWallSnapshot(db),
    gardenMilestone:cached ? cached.gardenMilestone??null : await readGardenMilestone(db),
    journey:await journeySnapshot(db),environmentMemory:cached?.environmentMemory??await environmentMemory(db),
    objects:await objectMemory(db),food:await foodView(db),
    vending:await vendingSnapshot(db),garden:await gardenSnapshot(db),
    wildflowers:await wildflowerSnapshot(db),
    autonomousEnabled:await autonomousEnabled(db),
    manualAutonomousEnabled:await manualAutonomousEnabled(db),
    scheduledAsleep:scheduledAsleep(new Date()),
  };
}
