export const STOCK_READER_ID="read-stock";
export const STOCK_READING_TTL_MS=120_000;
const sensorPrefix="Utility result "+STOCK_READER_ID+" (untrusted data): ";
export type StockReading={observedAt:string;trees:{id:string;stock:number}[];invalidatedBy?:"picked"|"observed_change"};
export function captureStockReading(output:string|null,now:Date):StockReading|undefined{
  if(!output?.startsWith(sensorPrefix))return;
  try{
    const {trees}=JSON.parse(output.slice(sensorPrefix.length));
    if(!Array.isArray(trees)||trees.length!==2||new Set(trees.map(t=>t?.id)).size!==2||
      trees.some(t=>!["tree_001","tree_004"].includes(t?.id)||!Number.isInteger(t.stock)||t.stock<0||t.stock>9))return;
    return {observedAt:now.toISOString(),trees:trees.map(({id,stock})=>({id,stock}))};
  }catch{return;}
}
export function stockKnowledge(reading:StockReading|undefined,now:Date){
  if(!reading)return;
  const observed=Date.parse(reading.observedAt);
  if(!Number.isFinite(observed)||observed>now.getTime())return;
  const ageSeconds=Math.floor((now.getTime()-observed)/1_000);
  const status=reading.invalidatedBy||now.getTime()-observed>=STOCK_READING_TTL_MS?"stale":"recent";
  return {status,source:"read-stock",observedAt:reading.observedAt,ageSeconds,
    expiresAt:new Date(observed+STOCK_READING_TTL_MS).toISOString(),trees:reading.trees,
    reason:reading.invalidatedBy??(status==="stale"?"expired":null),liveChangesUnknown:true} as const;
}
export function contradictStockReading(reading:StockReading|undefined,treeId:string,
  observedStock?:number):StockReading|undefined{
  const entry=reading?.trees.find(t=>t.id===treeId);
  if(!reading||!entry||reading.invalidatedBy||observedStock===entry.stock)return reading;
  return {...reading,invalidatedBy:observedStock===undefined?"picked":"observed_change"};
}
