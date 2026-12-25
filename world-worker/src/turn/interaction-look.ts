import type {InteractionLook} from "../../../shared/world-model/world";
import {destination,objectAt,objectById,type Point} from "../../../shared/world-model/world-map";
import {DISCOVERY_MARKER_ID} from "../../../shared/world-model/discovery-marker";
import {GALLERY_WALL_ID} from "../../../shared/world-model/gallery-wall";
import {TERMINAL_ID} from "../../../shared/world-model/terminal";
import type {DecisionTool} from "../decision-schema";

// Presentation only: use the actual target of a completed tool, never a nearby
// object's guess or the model's prose. No navigation or access rules live here.
export function interactionLook(call:DecisionTool|null,from:Point,
  flowers:readonly (Point&{id:string})[],plots:readonly (Point&{id:string})[],marker?:Point|null):InteractionLook|undefined {
  if(!call)return;
  let target:(Point&{id?:string})|undefined;
  switch(call.name){
    case "inspect":target=objectAt(destination(from,call.direction))??undefined;break;
    case "pick_fruit":target=objectById(call.treeId);break;
    case "edit_wildflower_patch":case "pick_flowers":target=flowers.find(p=>p.id===call.patchId);break;
    case "plant_wildflower_seed":target=destination(from,call.direction);break;
    case "plant_seed":case "water_plot":case "harvest_crop":target=plots.find(p=>p.id===call.plotId);break;
    case "take_can":case "fill_can":target=objectById("well_001");break;
    case "sell_item":case "confirm_sale":case "cancel_sale":target=objectById("store_001");break;
    case "buy_item":target=objectById(call.itemId==="trowel"?"store_001":"vending_001");break;
    case "ask_oracle":target=objectById("oracle_001");break;
    case "hang_artwork":target=objectById(GALLERY_WALL_ID);break;
    case "manage_website":case "manage_tool":case "write_code_draft":target=objectById(TERMINAL_ID);break;
    case "inspect_discovery_marker":if(marker)target={id:DISCOVERY_MARKER_ID,x:marker.x,y:marker.y};break;
  }
  if(!target||(target.x===from.x&&target.y===from.y))return;
  return {from:{x:from.x,y:from.y},target:{x:target.x,y:target.y},objectId:target.id};
}
