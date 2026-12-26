import {gardenMapForParcels,LAND_PRICE,parcelObjects,parcelOrigin,type LandDirection,type LandParcel} from "../../../shared/world-model/land-parcels";
export async function readLand(db:D1Database):Promise<LandParcel[]>{
 try{
 const rows=await db.prepare("SELECT direction,acquired_at,terrain,objects FROM garden_land ORDER BY direction").all<{direction:LandDirection;acquired_at:string;terrain:"grass";objects:string}>();
 return rows.results.map(r=>({...r,objects:JSON.parse(r.objects)}));
 }catch(e){if(/no such table.*garden_land/i.test(String(e)))return [];throw e;}
}
export async function readGardenMap(db:D1Database){return gardenMapForParcels(await readLand(db));}
export async function acquireLand(db:D1Database,direction:LandDirection,key:string,now:Date){
 if(direction!=="east"&&direction!=="south")throw Error("Unknown adjacent parcel");
 const objects=parcelObjects(direction), origin=parcelOrigin(direction);
 // One expansion initially. The receipt guard, debit and materialisation are atomic.
 const receipt=JSON.stringify({direction,cost:LAND_PRICE,origin,terrain:"grass",objects});
 const message=`Acquired the ${direction} 16×16 parcel for ${LAND_PRICE} coins; two soil plots, stone, shrubs and wildflowers are now accessible.`;
 const results=await db.batch([
  db.prepare("INSERT INTO garden_transactions(source_key,action,detail) SELECT ?,CASE WHEN NOT EXISTS(SELECT 1 FROM garden_land) AND EXISTS(SELECT 1 FROM vending_state WHERE id=1 AND coins>=?) THEN 'acquire_land' ELSE NULL END,?").bind(key,LAND_PRICE,receipt),
  db.prepare("UPDATE vending_state SET coins=coins-? WHERE id=1").bind(LAND_PRICE),
  db.prepare("INSERT INTO garden_land(direction,acquired_at,objects) VALUES(?,?,?)").bind(direction,now.toISOString(),JSON.stringify(objects)),
  db.prepare("INSERT INTO wildflower_patches(id,x,y,blooms,regrow_at,planted_at) VALUES(?,?,?,3,NULL,?)").bind("wildflowers_land_"+direction,origin.x+3,origin.y+3,now.getTime()),
  ...objects.filter(o=>o.kind==="plot").map(o=>db.prepare("INSERT INTO garden_plots(id,x,y) VALUES(?,?,?)").bind(o.id,o.x,o.y)),
  db.prepare("INSERT INTO events(kind,action,content) VALUES('tool','LAND_ACQUIRED',?)").bind(message),
 ]);
 return {message,eventId:results.at(-1)?.meta.last_row_id};
}
