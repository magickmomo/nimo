// Read only the public event type, never model prose or private trace details.
type ActivityEvent = { kind:string; action:string|null; created_at:string };

const thoughts = new Map([
  ["THINK","thinking"],["OBSERVE","looking around"],["REMEMBER","remembering"],
  ["WRITE_JOURNAL","writing in his journal"],
]);
const tools = new Map([
  ["SKETCH_STARTED","drawing"],["SKETCH_DRAWN","drawing"],["SKETCH_FINISHED","finishing a drawing"],
  ["ARTWORK_INSPECTED","looking at his art"],["INSPECT_OK","looking more closely"],
  ["EAT_OK","eating"],["PICK_OK","picking fruit"],["FLOWERS_PICKED","picking flowers"],
  ["PLANT_SEED_OK","planting"],["FLOWER_SEED_PLANTED","planting"],["WATER_PLOT_OK","watering"],
  ["HARVEST_CROP_OK","harvesting"],["PURCHASE_OK","shopping"],["SELL_ITEM_OK","selling something"],
  ["ORACLE_ASK","asking the Oracle"],["WRITE_OK","writing"],["OBJECT_NOTE_OK","taking notes"],
  ["RETRIEVAL_OK","looking something up"],["RESTED","resting"],
  ["FLOWER_DISCARDED","sorting his bag"],["DISCARD_OK","sorting his bag"],
  ["TAKE_CAN_OK","collecting a watering can"],["FILL_CAN_OK","refilling his watering can"],
  ["TERMINAL_DRAFT_SAVED","writing code at Terminal"],
  ["PROJECT_CREATED","planning a project"],["PROJECT_UPDATED","working on a project"],
]);

// Keep the latest recognised action even after it stops being current.
const RECENT_ACTIVITY_MS = 90_000;
export function worldActivityLabel({considering,goal,events,now,lastTick,offline,asleep,paused,budgetBenchRest}:{
  considering?:boolean;goal?:string|null;
  events:readonly ActivityEvent[];now:number;lastTick:string|null;
  offline?:boolean;asleep?:boolean;paused?:boolean;budgetBenchRest?:boolean;
}):string {
  if(!offline&&asleep)return "Nimo is sleeping";
  if(!offline&&paused)return "Nimo is paused";
  if(!offline&&budgetBenchRest)return "Nimo is resting on the bench";
  if(!offline&&considering)return goal?.trim()?"Considering · "+goal.trim():"Nimo is considering his next move";
  const turnStarted=lastTick?Date.parse(lastTick):-Infinity;
  for(const event of events){
    const at=Date.parse(event.created_at);
    if(!Number.isFinite(at))continue;
    // Actual walking is supplied by the rendered journey; a completion is history.
    if(event.kind==="tool"&&event.action==="TRAVEL_OK")return "Last action: travel";
    const labels=event.kind==="thought"?thoughts:event.kind==="tool"?tools:null;
    const label=labels?.get(event.action??"");
    if(label){
      const current=!offline && at>=turnStarted && now-at<=RECENT_ACTIVITY_MS;
      return current ? "Nimo is "+label : "Last seen: "+label;
    }
  }
  return offline ? "Live activity unavailable" : "Nimo is taking a moment";
}
