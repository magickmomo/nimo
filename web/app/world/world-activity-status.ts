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
]);

// After a quiet interval, a completed action is no longer his current activity.
const RECENT_ACTIVITY_MS = 90_000;
export function worldActivityLabel({events,now,lastTick,offline,asleep,paused}:{
  events:readonly ActivityEvent[];now:number;lastTick:string|null;
  offline?:boolean;asleep?:boolean;paused?:boolean;
}):string {
  if(offline)return "Live activity unavailable";
  if(asleep)return "Nimo is sleeping";
  if(paused)return "Nimo is paused";
  const turnStarted=lastTick?Date.parse(lastTick):-Infinity;
  for(const event of events){
    const at=Date.parse(event.created_at);
    if(!Number.isFinite(at)||at<turnStarted||now-at>RECENT_ACTIVITY_MS)continue;
    const labels=event.kind==="thought"?thoughts:event.kind==="tool"?tools:null;
    const label=labels?.get(event.action??"");
    if(label)return "Nimo is "+label;
  }
  return "Nimo is taking a moment";
}
