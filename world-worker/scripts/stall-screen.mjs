// Experiment only. A synthetic reconstruction of the journal loop observed
// on 12 December (decision audit trace 19164), not a historical world export.
import {isolatedWorld} from "./isolated-world.mjs";
export function writeStallFixture(path,now=Date.now()){
  const {sqlite}=isolatedWorld();
  try{
    sqlite.exec(`UPDATE world_position SET x=7,y=7;
      UPDATE world SET state=json_set(state,'$.emotions.hunger',0.24,'$.emotions.curiosity',1,'$.currentGoal',NULL,'$.tickCount',12)`);
    sqlite.exec("INSERT INTO nimo_sketchbook(id,purchase_key,owned_at) VALUES(1,'stall-fixture','2026-12-12')");
    const insert=sqlite.prepare("INSERT INTO events(created_at,kind,content,action) VALUES(?,'thought',?,'WRITE_JOURNAL')");
    const notes=["The garden remains quiet. The clearing looks much as it did before.",
      "The same quiet clearing is here. Nothing in the scene seems different.",
      "The familiar clearing is still quiet. The view is much the same."];
    for(let i=0;i<12;i++)insert.run(new Date(now-(12-i)*180000).toISOString(),notes[i%notes.length]);
    sqlite.prepare("VACUUM INTO ?").run(path);
  } finally {sqlite.close();}
}

// The count endpoint measures inputs, not generated decisions. If it fails,
// do not send a generation request. Trim only optional duplicated background,
// never the summary, single recent event, offered tools, needs or evidence IDs.
export async function fitDecisionRequest(request,count,ceiling=6000){
  const measured=await count(request);
  if(!Number.isSafeInteger(measured)||measured<=0)throw Error("Input token count unavailable");
  if(measured<=ceiling)return {request,tokens:measured,trimmed:false};
  const parts=request.input.split("\n\n");
  const c=JSON.parse(parts[1]);
  for(const key of ["workspace","oracleHistory","creatorRequests"]) if(Array.isArray(c[key]))c[key]=[];
  if(c.sketchbook?.recent)c.sketchbook.recent=[];
  // Only truncate long descriptions; preserve recalled facts' IDs and schema.
  if(Array.isArray(c.recentMemories))c.recentMemories=c.recentMemories.map(m=>({
    ...m,statement:typeof m.statement==="string"?m.statement.slice(0,150):m.statement,
  }));
  parts[1]=JSON.stringify(c);
  const compact={...request,input:parts.join("\n\n")};
  const resized=await count(compact);
  if(!Number.isSafeInteger(resized)||resized<=0)throw Error("Input token count unavailable");
  if(resized>ceiling)throw Error("Decision input remains above 6000 after compacting");
  return {request:compact,tokens:resized,trimmed:true};
}

const outcomes = new Set(["FLOWER_SEED_PLANTED","SELL_ITEM_OK","PURCHASE_OK","GALLERY_ARTWORK_HUNG",
  "SKETCH_FINISHED","PROJECT_CREATED","PROJECT_UPDATED","HARVEST_OK","PLANT_OK","WATER_OK"]);
export function scoreStallTurn({actions,before,after,meal}){
  const verified=actions.filter(s=>outcomes.has(s));
  if(after.strokes>before.strokes)verified.push("sketch_strokes_added");
  if(after.plotState!==before.plotState)verified.push("plot_changed");
  if(meal && meal.afterFullness-meal.beforeFullness>=10)verified.push("fullness_up_10");
  return [...new Set(verified)];
}
