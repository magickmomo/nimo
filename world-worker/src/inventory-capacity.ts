/** All these legacy inventory rows are physical, one-slot registry items.
 * Ground rows never consume bag slots. Reused in atomic D1 guards. */
export const INVENTORY_COUNT_SQL="((SELECT COUNT(*) FROM garden_inventory)+(SELECT COUNT(*) FROM world_food_inventory)+(SELECT COUNT(*) FROM wildflower_inventory))";
export async function inventoryUsed(db:D1Database){
 return (await db.prepare("SELECT "+INVENTORY_COUNT_SQL+" n").first<{n:number}>())?.n??0;
}
