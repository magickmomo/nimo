import type {EventRow} from "../journal/events";

export const goalOriginField={anyOf:[{type:"null"},{type:"object",additionalProperties:false,
  required:["eventId","why"],properties:{eventId:{type:"integer"},why:{type:"string"}}}]};
export type GoalOrigin={eventId:number;why:string};
export const goalOpportunityGuidance="If goalOpportunities is present, ask what is worth following up. These outcomes are evidence, not assignments. You may act without a goal, choose your own direction, or attach goalOrigin (one offered event ID and what you want to find out or change) to a new goal with doneWhen. Otherwise use goalOrigin=null.";

export function goalOpportunities(history:readonly EventRow[]){
  const result:{eventId:number;observation:string}[]=[];
  const seen=new Set<string>();
  for(const e of history.slice(0,32)){
    if(e.kind!=="tool"||!e.action)continue;
    let observation:string|undefined;
    switch(e.action){
      case "WRITE_ERROR": {
        if(/two free bag slots for the flower/i.test(e.content))observation="Flower picking failed: it needs two free bag slots.";
        else if(/bag is full\. Free one slot to pick fruit/i.test(e.content))observation="Fruit picking failed: the bag was full.";
        else if(/tree (?:has no fruit|is out of fruit)|no fruit (?:left|on)/i.test(e.content))observation="A fruit pick failed because the tree had no fruit.";
        break;
      }
      case "SKETCH_FINISHED": {
        const id=/^Finished drawing #(\d+)$/.exec(e.content)?.[1];
        if(id)observation="Finished drawing #"+id+".";
        break;
      }
      case "FLOWERS_PICKED": observation="Gathered a wildflower.";break;
      case "SELL_ITEM_OK": observation="Sold an item and freed bag space.";break;
      case "PICK_OK": observation="Collected fruit from a tree.";break;
      case "TERMINAL_DRAFT_SAVED": observation="Saved a private draft at the Terminal.";break;
    }
    const key=e.action==="WRITE_ERROR"?observation:e.action;
    if(!observation||seen.has(key!))continue;
    seen.add(key!);
    result.push({eventId:e.id,observation});
    if(result.length===3)break;
  }
  return result;
}

export function validateGoalOrigin(raw:unknown,offered:readonly {eventId:number}[]):GoalOrigin|undefined{
  if(typeof raw!=="object"||raw===null)return;
  const {eventId,why}=raw as Partial<GoalOrigin>;
  const reason=typeof why==="string"?why.trim():"";
  if(typeof eventId==="number"&&Number.isSafeInteger(eventId)&&offered.some(e=>e.eventId===eventId)
    &&reason.length>0&&reason.length<=180)return {eventId,why:reason};
}
