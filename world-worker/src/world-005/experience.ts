import type {Turn} from "./state";
import {compareObservations} from "../memory/object-memory";

const actionCodes: Record<string,string> = {
  walk:"TRAVEL_OK",inspect:"INSPECT_OK",eat:"EAT_OK",pick:"PICK_OK",buy:"PURCHASE_OK",
  sell:"SELL_ITEM_OK",plant:"PLANT_SEED_OK",water:"WATER_PLOT_OK",harvest:"HARVEST_CROP_OK",
  refill:"FILL_CAN_OK",rest:"RESTED",
};

export async function syncTurn(db:D1Database, turn:Turn) {
  const id=turn.appliedVersion;
  const name=turn.mental?.action??(JSON.parse(turn.selected) as {name:string}).name;
  const kind=turn.mental?"thought":"tool";
  const action=turn.mental
    ? ({write_journal:"WRITE_JOURNAL",search_memory:"RETRIEVAL_OK",update_intention:"OBSERVE"}[name]??"THINK")
    : turn.applied ? actionCodes[name]??"GARDEN_005_OK" : "GARDEN_005_ERROR";
  const statements=[db.prepare("INSERT OR IGNORE INTO events(id,created_at,kind,content,action) VALUES(?,?,?,?,?)")
    .bind(id,new Date(turn.at).toISOString(),kind,turn.mental?.text??turn.outcome,action)];
  if (!turn.mental) statements.push(db.prepare(`INSERT OR IGNORE INTO episodic_memory
    (event_id,decision_key,subject,context_json,outcome_json) VALUES(?,?,?,?,?)`)
    .bind(id,turn.id,turn.outcomeSubject??name,JSON.stringify(turn.input),
      JSON.stringify({verified:true,applied:turn.applied,outcome:turn.outcome,delta:turn.delta})));
  if (action==="INSPECT_OK" && turn.outcomeSubject) {
    const previous=await db.prepare("SELECT properties_json FROM object_observations WHERE object_id=? ORDER BY id DESC LIMIT 1")
      .bind(turn.outcomeSubject).first<{properties_json:string}>();
    const properties={observation:turn.outcome};
    const comparison=compareObservations(previous?JSON.parse(previous.properties_json):null,properties);
    statements.push(db.prepare(`INSERT OR IGNORE INTO object_observations(id,object_id,observed_at,properties_json,comparison,changed_properties)
      VALUES(?,?,?,?,?,?)`).bind(id,turn.outcomeSubject,new Date(turn.at).toISOString(),JSON.stringify(properties),
      comparison.comparison,JSON.stringify(comparison.changedProperties)));
  }
  const results=await db.batch(statements);
  return results.reduce((total,result)=>total+(result.meta.rows_written??0),0);
}
