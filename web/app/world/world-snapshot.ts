import type {PlantContainer} from "../../../shared/world-model/plant-species";
import type {GroundItem} from "../../../shared/world-model/physical-items";
import type {HourlyIntentionView} from "../../../shared/world-model/hourly-intention";
import type {GalleryArtwork} from "../../../shared/world-model/gallery-wall";
import type {DiscoveryMarker} from "../../../shared/world-model/discovery-marker";
import type {AllotmentCrop} from "../../../shared/world-model/allotment-crops";
import type {WorldEvent,WorldState} from "../../lib/world";
import type {JourneyView} from "./isometric-world";

export type ObjectRecord = {
  id:string;kind:string;x:number;y:number;label:string;note:string;
  inspectionCount:number;latestComparison:string|null;
  observations:{id:number;at:string;comparison:string;changedProperties:string[];
    properties:{appearance?:string;blocksMovement?:boolean}}[];
};
export type TraceRecord = {
  id:number;started_at:string;finished_at:string|null;kind:string;
  status:string;detail:string;result:string|null;
};
export type Snapshot = {
  offline?:boolean;
  hourlyIntention?:HourlyIntentionView|null;
  activeRest?:{until:string;atNook:boolean}|null;
  energy?:number|null;
  curiosity?:number|null;
  cachedAt?:string;
  objects?: ObjectRecord[];
  galleryWall?:GalleryArtwork|null;
  terminal?:{enabled:boolean;savedToday:boolean;usedToday?:boolean};
  discoveryMarker?:DiscoveryMarker|null;
  actionTrace?: TraceRecord[];
  world: { state: WorldState; next_tick: string };
  events: WorldEvent[];
  gardenMilestone?: Pick<WorldEvent,"action"|"kind"|"created_at"|"content">|null;
  documents?: { path: string; content: string; revision: number; updated_at: string }[];
  autonomousEnabled?: boolean;
  manualAutonomousEnabled?:boolean;
  scheduledAsleep?:boolean;
  availableTools?: string[];
  hungerRate?:number;
  vending?:{machineId:string;coins:number;inspected:boolean;miningHelmetEquipped?:boolean;items:{id:string;label:string;price:number;available:boolean;description:string}[]};
  garden?:{coins:number;inventoryUsed:number;capacity:number;inventory:{id:number;kind:string;water_units:number}[];plots:{id:string;x:number;y:number;stage:string;ready:boolean;crop?:AllotmentCrop}[]};
  groundItems?:GroundItem[];
  pots?:PlantContainer[];
  wildflowers?:{patches:{id:string;x:number;y:number;blooms:number}[];inventory:{id:number;kind:"wildflower"|"flower_seed"}[]};
  food?:{trees:{id:string;seen_fruit:string|null;last_seen_stock:number|null;last_inspected_at:string|null}[];inventory:{id:number;fruit:"amber"|"blue"|"red"}[];capacity:number;knowledge:{fruit:string;count:number;mean:number|null;minimum_relief:number}[]};
  position?: { x: number; y: number };
  journey?: JourneyView;
  environmentMemory?: {
    visited: { x: number; y: number; visit_count: number }[];
    seen: { x: number; y: number }[];
    inspected: { x: number; y: number; kind: string; description: string; inspection_count: number }[];
  };
};

export function getBudgetPause(state:WorldState|undefined) {
  const pause=(state as (WorldState & {budgetPause?:{status:"exhausted"|"paced"|"stopped";retryAt:string;benchRest?:"pending"|"seated"|"unavailable"}})|undefined)?.budgetPause;
  const pauseLabel=pause?.status==="paced"?"Budget pacing":pause?.status==="stopped"?"Budget safety stop":"Budget exhausted";
  return {pause,pauseLabel};
}
