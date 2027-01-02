import {physicalItemId,physicalItemSource,type LegacyItemSource} from "../../shared/world-model/physical-items";
import {type ItemKind} from "../../shared/world-model/item-registry";
import {isWalkable,type Point} from "../../shared/world-model/world-map";
import {INVENTORY_COUNT_SQL} from "./inventory-capacity";
import {LIVE_GARDEN_RULES} from "./world/live-garden-rules";
export type HarvestYield={id:string;kind:ItemKind;ground:boolean;position:Point};
/** Append these statements *after* the primary harvest and transaction claim.
 * The bonus's autoincrement ID is reserved in the original bag table. It
 * either stays there or transfers to the ground in the same atomic batch.
 * No transient over-capacity state can be observed outside that transaction. */
export function harvestBonus(db:D1Database,seed:ItemKind,position:Point,key:string){
 const source=physicalItemSource(seed);
 if(!source||source==="world_food_inventory"||!isWalkable(position))throw Error("Invalid harvest yield or drop tile");
 const prefix=physicalItemId(source,1).split(":")[0]+":";
 const full=INVENTORY_COUNT_SQL+">"+LIVE_GARDEN_RULES.inventoryCapacity;
 const coordinate="("+String(position.x+1)+", "+String(position.y+1)+")";
 return {
  statements:[
   db.prepare(`INSERT INTO ${source}(kind) VALUES(?)`).bind(seed),
   // UPDATE keeps last_insert_rowid() referring to the just-created seed.
   db.prepare("UPDATE garden_transactions SET detail=detail||?||?||last_insert_rowid()||') '||CASE WHEN "+full+" THEN ? ELSE 'in bag.' END WHERE source_key=?")
      .bind(" Seed "+seed+" (",prefix,"on ground at "+coordinate+".",key),
   db.prepare(`INSERT INTO ground_items(id,kind,legacy_id,x,y,water_units,acquired_at)
    SELECT ?||id,kind,id,?,?,0,created_at FROM ${source} WHERE id=last_insert_rowid() AND ${full}`).bind(prefix,position.x,position.y),
   db.prepare(`DELETE FROM ${source} WHERE id=(SELECT max(id) FROM ${source}) AND EXISTS(SELECT 1 FROM ground_items WHERE id=?||(SELECT max(id) FROM ${source}))`).bind(prefix),
  ],
  result(results:readonly D1Result[]):HarvestYield{
   return {id:physicalItemId(source as LegacyItemSource,results[0].meta.last_row_id!),kind:seed,ground:results[2].meta.changes===1,position};
  }
 };
}
export function bonusMessage(result:HarvestYield){
 return " Seed "+result.kind+" ("+result.id+") "+(result.ground?"on ground at ("+(result.position.x+1)+", "+(result.position.y+1)+").":"in bag.");
}
