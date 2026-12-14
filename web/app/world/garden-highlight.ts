import type {WorldEvent} from "../../lib/world";

export type GardenHighlight={text:string;at:number;newSinceVisit:boolean};
export type HighlightEvent=Pick<WorldEvent,"action"|"kind"|"created_at"|"content">;
const gardenDate=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",dateStyle:"medium"});

/** Use explicit public outcomes. In particular, SKETCH_FINISHED also labels abandoned sketches. */
function eventHighlight(event:HighlightEvent) {
  if(event.kind!=="tool")return null;
  switch(event.action){
    case "HARVEST_CROP_OK":{
      const crop=/^(turnip|carrot|tomato)$/.exec(event.content)?.[1]??/^HARVEST_CROP OK: Harvested one (turnip|carrot|tomato) from plot_\d+$/.exec(event.content)?.[1];
      return crop?`Nimo harvested a ${crop}.`:"Nimo harvested a crop.";
    }
    case "SKETCH_FINISHED":
      return (event.content==="finished"||/^Finished drawing #\d+$/.test(event.content))?"Nimo finished a drawing.":null;
    case "GALLERY_ARTWORK_HUNG":return "Nimo hung a drawing in the gallery.";
    case "FLOWER_SEED_PLANTED":return "Nimo planted a wildflower seed.";
    case "PLANT_SEED_OK":return "Nimo planted a new crop.";
    default:return null;
  }
}

// Inputs are the snapshots and journal pages the visitor already receives.
export function findGardenHighlight(events:readonly HighlightEvent[],now:number,lastVisit:number|null,markerApprovedAt?:string|null):GardenHighlight|null {

  let latest:GardenHighlight|null=null;
  function consider(text:string,created:string) {
    const at=Date.parse(created);
    if(!Number.isFinite(at)||at>now||now-at>7*86400000||(latest&&at<=latest.at))return;
    latest={text,at,newSinceVisit:lastVisit!==null&&at>lastVisit};
  }
  if(markerApprovedAt)consider("A new discovery marker appeared in the garden.",markerApprovedAt);
  for(const event of events){
    const text=eventHighlight(event);
    if(text)consider(text,event.created_at);
  }
  return latest;
}

export function highlightIsToday(at:number,now:number) {
  return gardenDate.format(at)===gardenDate.format(now);
}

export function previousGardenVisit(raw:string|null,now:number) {
  if(!raw)return null;
  const parsed=Number(raw);
  return Number.isFinite(parsed)&&parsed>0&&parsed<=now?parsed:null;
}
