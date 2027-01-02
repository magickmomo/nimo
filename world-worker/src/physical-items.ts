import {physicalItemSource,validPhysicalItemId,type GroundItem,type LegacyItemSource} from "../../shared/world-model/physical-items";
import {isItemKind,itemDefinition,type ItemKind} from "../../shared/world-model/item-registry";
import {isWalkable,type Point} from "../../shared/world-model/world-map";
import {physicalItemBlocker,physicalItemEvent,physicalItemReceipt,type PhysicalItemAction} from "./decision/physical-item-capabilities";
import {INVENTORY_COUNT_SQL as inventoryCount} from "./inventory-capacity";
import {INVENTORY_CAPACITY,transactionGuardSql} from "./garden";
type Row={id:string;kind:ItemKind;legacy_id:number;x:number;y:number;water_units:number;acquired_at:string};
export const groundItem=(r:Row):GroundItem=>({id:r.id,kind:r.kind,x:r.x,y:r.y,waterUnits:r.water_units});
const fields="id,kind,legacy_id,x,y,water_units,acquired_at";
const prefixSources={f:"world_food_inventory",g:"garden_inventory",w:"wildflower_inventory"} as const;
const timeField=(s:LegacyItemSource)=>s==="world_food_inventory"?"picked_at":"created_at";
const kindField=(s:LegacyItemSource)=>s==="world_food_inventory"?"fruit":"kind";
const waterField=(s:LegacyItemSource)=>s==="garden_inventory"?"water_units":"0";
export function visibleGroundItems(items:readonly GroundItem[],visibleTiles:readonly Point[]){
 return items.filter(i=>visibleTiles.some(p=>p.x===i.x+1&&p.y===i.y+1)).map(i=>({...i,x:i.x+1,y:i.y+1}));
}
/** Indexed local window. Nearest items are first; avoid unbounded actor context. */
export async function nearbyGroundItems(db:D1Database,position:Point){
 const {x,y}=position;
 const rows=await db.prepare("SELECT "+fields+" FROM ground_items WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ? ORDER BY abs(x-?)+abs(y-?),id LIMIT 24").bind(x-4,x+4,y-4,y+4,x,y).all<Row>();
 return rows.results.map(groundItem);
}
export async function groundSnapshot(db:D1Database){
 return (await db.prepare("SELECT "+fields+" FROM ground_items ORDER BY id").all<Row>()).results.map(groundItem);
}
/** Move the exact legacy instance, retaining timestamps and water. Transaction
 * claim, source existence, capacity, destination and event are one atomic batch.
 * The slot-cost rule is shared; all currently droppable legacy rows cost one. */
export async function transferPhysicalItem(db:D1Database,position:Point,action:PhysicalItemAction,id:string,key:string){
 if(!validPhysicalItemId(id)||!isWalkable(position))throw Error("Invalid item or position");
 const source=prefixSources[id[0] as keyof typeof prefixSources],legacyId=Number(id.slice(2));
 const kind=kindField(source),time=timeField(source),water=waterField(source);
 const current=action==="drop_item"
  ?await db.prepare(`SELECT ${kind} kind,${water} water_units,${time} acquired_at FROM ${source} WHERE id=?`).bind(legacyId).first<Pick<Row,"kind"|"water_units"|"acquired_at">>()
  :await db.prepare("SELECT "+fields+" FROM ground_items WHERE id=?").bind(id).first<Row>();
 if(!current||!isItemKind(current.kind)||physicalItemSource(current.kind)!==source)throw Error("Item is not in the expected location");
 const row=action==="drop_item"?{...current,id,legacy_id:legacyId,...position}:current as Row;
 const item=groundItem(row as Row);
 const n=await db.prepare("SELECT "+inventoryCount+" n").first<{n:number}>();
 const potPlacement=action==="drop_item"&&item.kind==="plant_pot";
 const emptyPredicate="NOT EXISTS(SELECT 1 FROM ground_items WHERE x=? AND y=?) AND NOT EXISTS(SELECT 1 FROM wildflower_patches WHERE x=? AND y=?) AND NOT EXISTS(SELECT 1 FROM discovery_marker WHERE x=? AND y=?)";
 const emptyArgs=[position.x,position.y,position.x,position.y,position.x,position.y];
 const canPlacePot=potPlacement?!!(await db.prepare("SELECT 1 ok WHERE "+emptyPredicate).bind(...emptyArgs).first()):false;
 const blocker=physicalItemBlocker(action,id,{position,canPlacePot,canDrop:isWalkable(position),carried:action==="drop_item"?[item]:[],ground:action==="pick_up_item"?[item]:[],inventoryUsed:n?.n??INVENTORY_CAPACITY,capacity:INVENTORY_CAPACITY});
 if(blocker)throw Error(blocker);
 const message=physicalItemReceipt(action,item),event=physicalItemEvent(action);
 // Verify the precise source row plus state used by the receipt, and the
 // actor position in the same transaction. A repeated key aborts every write.
 const at="EXISTS(SELECT 1 FROM world_position WHERE x=? AND y=?)";
 const predicate=action==="drop_item"
   ?`EXISTS(SELECT 1 FROM ${source} WHERE id=? AND ${kind}=? AND ${water}=? AND ${time}=?) AND NOT EXISTS(SELECT 1 FROM ground_items WHERE id=?) AND ${at}`
   :`EXISTS(SELECT 1 FROM ground_items WHERE id=? AND kind=? AND x=? AND y=? AND water_units=? AND acquired_at=?) AND NOT EXISTS(SELECT 1 FROM ${source} WHERE id=?) AND ${inventoryCount}<=? AND ${at}`;
 const args=action==="drop_item"?[legacyId,item.kind,item.waterUnits,row.acquired_at,id,position.x,position.y]:
   [id,item.kind,item.x,item.y,item.waterUnits,row.acquired_at,legacyId,INVENTORY_CAPACITY-itemDefinition(item.kind).slotCost,position.x,position.y];
 const claim=db.prepare(transactionGuardSql(predicate+(potPlacement?" AND "+emptyPredicate:""))).bind(key,...args,...(potPlacement?emptyArgs:[]),action,message);
 const move=action==="drop_item"?[
   db.prepare("INSERT INTO ground_items("+fields+") VALUES(?,?,?,?,?,?,?)").bind(id,item.kind,legacyId,item.x,item.y,item.waterUnits,row.acquired_at),
   db.prepare(`DELETE FROM ${source} WHERE id=?`).bind(legacyId)
 ]:[
   source==="garden_inventory"?db.prepare(`INSERT INTO ${source}(id,${kind},water_units,${time}) VALUES(?,?,?,?)`).bind(legacyId,item.kind,item.waterUnits,row.acquired_at):
    db.prepare(`INSERT INTO ${source}(id,${kind},${time}) VALUES(?,?,?)`).bind(legacyId,item.kind,row.acquired_at),
   db.prepare("DELETE FROM ground_items WHERE id=?").bind(id)
 ];
 const results=await db.batch([claim,...move,db.prepare("INSERT INTO events(kind,action,content) VALUES('tool',?,?)").bind(event,message)]);
 return {message,event,eventId:results[3].meta.last_row_id!};
}
