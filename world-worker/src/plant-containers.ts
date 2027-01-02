import {plantContainer,TREE_SPECIES,treeSpeciesForSeed,type TreeSpecies,type PlantContainer} from "../../shared/world-model/plant-species";
import {carriedPhysicalItems,validPhysicalItemId} from "../../shared/world-model/physical-items";
import {isWalkable,isBesideObject,type Point} from "../../shared/world-model/world-map";
import {itemDefinition} from "../../shared/world-model/item-registry";
import {gardenSnapshot,adjacent,INVENTORY_CAPACITY,transactionGuardSql} from "./garden";
import {INVENTORY_COUNT_SQL} from "./inventory-capacity";
import {nurseryBlocker,nurseryEvent,type NurseryAction,type NurseryTarget} from "./decision/nursery-capabilities";
type Row={id:number;soil:number;species:TreeSpecies|null;seed_id:string|null;planted_at:number|null;watered_at:number|null;x:number|null;y:number|null};
const view="SELECT p.*,g.x,g.y FROM plant_containers p LEFT JOIN ground_items g ON g.id='g:'||p.id AND g.kind='plant_pot' LEFT JOIN garden_inventory i ON i.id=p.id AND i.kind='plant_pot' WHERE (i.id IS NOT NULL OR g.id IS NOT NULL)";
function toPot(r:Row,now:number):PlantContainer{
 return plantContainer({id:"g:"+r.id,soil:r.soil===1,species:r.species,seedId:r.seed_id,plantedAt:r.planted_at,wateredAt:r.watered_at,position:r.x===null||r.y===null?null:{x:r.x,y:r.y}},now);
}
export async function plantContainerSnapshot(db:D1Database,now=Date.now(),position?:Point){
 const query=position?db.prepare(view+" AND p.id IN (SELECT id FROM garden_inventory WHERE kind='plant_pot' UNION SELECT legacy_id FROM ground_items WHERE kind='plant_pot' AND x BETWEEN ? AND ? AND y BETWEEN ? AND ?) ORDER BY (i.id IS NULL),p.id LIMIT 40").bind(position.x-4,position.x+4,position.y-4,position.y+4):db.prepare(view+" ORDER BY p.id");
 return (await query.all<Row>()).results.map(r=>toPot(r,now));
}
const at="EXISTS(SELECT 1 FROM world_position WHERE x=? AND y=?)";
export async function buyPlantPot(db:D1Database,pos:Point,key:string){
 const price=itemDefinition("plant_pot").buyPrice;
 if(!isBesideObject(pos,"store_001"))throw Error("Stand next to the General Store");
 const results=await db.batch([
  db.prepare(transactionGuardSql(at+" AND EXISTS(SELECT 1 FROM vending_state WHERE id=1 AND coins>=?) AND "+INVENTORY_COUNT_SQL+"<?")).bind(key,pos.x,pos.y,price,INVENTORY_CAPACITY,"buy_plant_pot","Purchased plant pot"),
  db.prepare("UPDATE vending_state SET coins=coins-? WHERE id=1").bind(price),
  db.prepare("INSERT INTO garden_inventory(kind) VALUES('plant_pot')"),
  db.prepare("INSERT INTO plant_containers(id) VALUES(last_insert_rowid())"),
  db.prepare("UPDATE garden_transactions SET detail='Bought plant pot g:'||last_insert_rowid()||' for 2 coins.' WHERE source_key=?").bind(key),
  db.prepare("INSERT INTO events(kind,action,content) SELECT 'tool','PURCHASE_OK',detail FROM garden_transactions WHERE source_key=?").bind(key)
 ]);
 const id="g:"+results[2].meta.last_row_id;
 return {id,message:"Bought plant pot "+id+" for "+price+" coins.",eventId:results[5].meta.last_row_id!};
}
export async function operateNursery(db:D1Database,pos:Point,action:NurseryAction,target:NurseryTarget,key:string,now=Date.now()){
 if(!isWalkable(pos)||!validPhysicalItemId(target.potId)||!target.potId.startsWith("g:"))throw Error("Invalid pot");
 const [garden,pots]=await Promise.all([gardenSnapshot(db,now),plantContainerSnapshot(db,now,pos)]);
 const emptyPlots=garden.plots.filter(p=>p.stage==="empty"&&adjacent(pos,p));
 const carried=carriedPhysicalItems([],garden.inventory,[]);
 const blocker=nurseryBlocker(action,target,{position:pos,pots,carried,emptyPlotIds:emptyPlots.map(p=>p.id)});
 if(blocker)throw Error(blocker);
 const pot=pots.find(p=>p.id===target.potId)!,id=Number(pot.id.slice(2));
 // Exact observed contents and location are rechecked in the atomic commit.
 const location=pot.position?"EXISTS(SELECT 1 FROM ground_items WHERE id=? AND kind='plant_pot' AND x=? AND y=?)":"EXISTS(SELECT 1 FROM garden_inventory WHERE id=? AND kind='plant_pot')";
 let predicate=at+" AND "+location+" AND EXISTS(SELECT 1 FROM plant_containers WHERE id=? AND soil=? AND species IS ? AND seed_id IS ? AND planted_at IS ? AND watered_at IS ?)";
 const args:(string|number|null)[]=[pos.x,pos.y,...(pot.position?[pot.id,pot.position.x,pot.position.y]:[id]),id,pot.soil?1:0,pot.species,pot.seedId,pot.plantedAt,pot.wateredAt];
 let message:string,changes:D1PreparedStatement[];
 if(action==="fill_pot"){
  const plot=emptyPlots[0];
  predicate+=" AND EXISTS(SELECT 1 FROM garden_inventory WHERE kind='trowel') AND EXISTS(SELECT 1 FROM garden_plots WHERE id=? AND planted_at IS NULL AND watered_at IS NULL)";
  args.push(plot.id);message="Filled pot "+pot.id+" with soil from "+plot.id+".";
  changes=[db.prepare("UPDATE plant_containers SET soil=1 WHERE id=?").bind(id)];
 }else if(action==="plant_pot_seed"){
  const seed=carried.find(i=>i.id===target.seedId)!,species=treeSpeciesForSeed(seed.kind)!,seedId=Number(seed.id.slice(2));
  predicate+=" AND EXISTS(SELECT 1 FROM garden_inventory WHERE id=? AND kind=?)";args.push(seedId,seed.kind);
  message="Planted pot "+pot.id+" with "+species+" seed "+seed.id+".";
  changes=[db.prepare("UPDATE plant_containers SET species=?,seed_id=?,planted_at=? WHERE id=?").bind(species,seed.id,now,id),db.prepare("DELETE FROM garden_inventory WHERE id=? AND kind=?").bind(seedId,seed.kind)];
 }else{
  const can=garden.inventory.find(i=>i.kind==="watering_can"&&i.water_units>0)!;
  predicate+=" AND EXISTS(SELECT 1 FROM garden_inventory WHERE id=? AND kind='watering_can' AND water_units>0)";args.push(can.id);
  message="Watered pot "+pot.id+" for "+pot.species+"; ready at "+(now+TREE_SPECIES[pot.species!].saplingMs)+".";
  changes=[db.prepare("UPDATE plant_containers SET watered_at=? WHERE id=?").bind(now,id),db.prepare("UPDATE garden_inventory SET water_units=water_units-1 WHERE id=?").bind(can.id)];
 }
 const event=nurseryEvent(action);
 const results=await db.batch([db.prepare(transactionGuardSql(predicate)).bind(key,...args,action,message),...changes,db.prepare("INSERT INTO events(kind,action,content) VALUES('tool',?,?)").bind(event,message)]);
 return {message,event,eventId:results.at(-1)!.meta.last_row_id!};
}
