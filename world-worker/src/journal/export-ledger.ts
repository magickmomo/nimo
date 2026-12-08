import { documents } from "../workspace/documents";
import { environmentMemory } from "../world/environment-memory";
import { getWorld } from "../world/read-world";
import { getPosition } from "../world/position";
import { autonomousEnabled } from "../world/world-control";
import { journeySnapshot } from "../journeys";
import { objectMemory } from "../memory";
import { sketchbookSnapshot } from "../sketchbook";
import { foodView, hungerRate } from "../food";
import { vendingSnapshot } from "../vending";
import { wildflowerSnapshot } from "../wildflowers";

// Owner-only historical export. Snapshot polling stays small; this is a deliberate,
// on-demand read of the complete retained ledgers (up to 10,000 rows per table).
export async function exportLedger(db:D1Database, model:string) {
  const MAX_ROWS=10000;
  const ledgers=[
    ["events","SELECT id,created_at,kind,content,action FROM events ORDER BY id ASC LIMIT ?"],
    ["actionTrace","SELECT id,started_at,finished_at,kind,status,detail,result,metadata FROM action_trace ORDER BY id ASC LIMIT ?"],
    ["rewards","SELECT id,created_at,action,points,detail FROM world_rewards ORDER BY id ASC LIMIT ?"],
    ["objectObservations","SELECT id,object_id,observed_at,properties_json,comparison,changed_properties FROM object_observations ORDER BY id ASC LIMIT ?"],
    ["experienceEvaluations","SELECT id,source_key,event_id,created_at,action,subject,repetition,learning,surprise,progress,evidence FROM experience_evaluations ORDER BY id ASC LIMIT ?"],
    ["vendingAttempts","SELECT id,source_key,created_at,item_id,price,coins_at_attempt,success,message FROM vending_attempts ORDER BY id ASC LIMIT ?"],
    ["sketches","SELECT id,title,intention,status,strokes_json,stroke_count,paper_color,created_at,updated_at,finished_at FROM nimo_sketches ORDER BY id ASC LIMIT ?"],
  ] as const;
  const tables=await Promise.all(ledgers.map(async ([name,sql])=>{
    const result=await db.prepare(sql).bind(MAX_ROWS+1).all<Record<string,unknown>>();
    const truncated=result.results.length>MAX_ROWS;
    return {name,rows:result.results.slice(0,MAX_ROWS),truncated};
  }));
  const [world,position,journey,control,workspace,memory,objects]=await Promise.all([
    getWorld(db),getPosition(db),journeySnapshot(db),autonomousEnabled(db),
    documents(db),environmentMemory(db),objectMemory(db),
  ]);
  const result:Record<string,unknown>={
    format:"nimo-world-001-export-v1",exportedAt:new Date().toISOString(),model,
    world,position,journey,autonomousEnabled:control,
    documents:workspace,environmentMemory:memory,objects,sketchbook:await sketchbookSnapshot(db,true),food:await foodView(db),hungerRate:await hungerRate(db),vending:await vendingSnapshot(db),wildflowers:await wildflowerSnapshot(db),
    truncatedTables:tables.filter(t=>t.truncated).map(t=>t.name),
  };
  for(const table of tables) result[table.name]=table.rows.map(row=>{
    if(table.name==="actionTrace" && typeof row.metadata==="string") {
      try {return {...row,metadata:JSON.parse(row.metadata)}}catch{return row}
    }
    if(table.name==="objectObservations") {
      const convert=(key:"properties_json"|"changed_properties")=>{
        try {return JSON.parse(String(row[key]))}catch{return row[key]}
      };
      return {...row,properties:convert("properties_json"),changedProperties:convert("changed_properties")};
    }
    return row;
  });
  // Aggregate from already-exported action traces: no extra D1 queries or writes.
  const traces=result.actionTrace as {kind?:string;metadata?:{model?:string;usage?:{input_tokens?:number;cached_input_tokens?:number;output_tokens?:number}}}[];
  const calls=traces.filter(t=>t.kind==="decide"&&t.metadata?.usage);
  const totals={calls:calls.length,input_tokens:0,cached_input_tokens:0,output_tokens:0,by_model:{} as Record<string,{calls:number;input_tokens:number;cached_input_tokens:number;output_tokens:number}>};
  for(const t of calls){
    const usage=t.metadata!.usage!;
    const model=t.metadata!.model||"unknown";
    const bucket=totals.by_model[model]??={calls:0,input_tokens:0,cached_input_tokens:0,output_tokens:0};
    bucket.calls++;
    totals.input_tokens+=usage.input_tokens??0;
    totals.cached_input_tokens+=usage.cached_input_tokens??0;
    totals.output_tokens+=usage.output_tokens??0;
    bucket.input_tokens+=usage.input_tokens??0;
    bucket.cached_input_tokens+=usage.cached_input_tokens??0;
    bucket.output_tokens+=usage.output_tokens??0;
  }
  result.aiUsage={...totals,scope:"retained decision traces only",partial:tables.some(t=>t.name==="actionTrace"&&t.truncated)};
  return result;
}
