// Experiment only. A synthetic reconstruction of the journal loop observed
// on 12 December (decision audit trace 19164), not a historical world export.
import {isolatedWorld} from "./isolated-world.mjs";
export function writeStallFixture(path,now=Date.now(),scenario="journal"){
  const {sqlite}=isolatedWorld();
  try{
    sqlite.exec(`UPDATE world_position SET x=7,y=7;
      UPDATE world SET state=json_set(state,'$.emotions.hunger',0.24,'$.emotions.curiosity',1,'$.currentGoal',NULL,'$.tickCount',12)`);
    sqlite.exec("INSERT INTO nimo_sketchbook(id,purchase_key,owned_at) VALUES(1,'stall-fixture','2026-12-12')");
    const insert=sqlite.prepare("INSERT INTO events(created_at,kind,content,action) VALUES(?,?,?,?)");
    const notes=["The garden remains quiet. The clearing looks much as it did before.",
      "The same quiet clearing is here. Nothing in the scene seems different.",
      "The familiar clearing is still quiet. The view is much the same."];
    const at=i=>new Date(now-(12-i)*180000).toISOString();
    if(scenario==="journal"){
      for(let i=0;i<12;i++)insert.run(at(i),"thought",notes[i%notes.length],"WRITE_JOURNAL");
    }else if(scenario==="alternating"){
      for(let i=0;i<12;i++){
        if(i%2===0)insert.run(at(i),"thought","The same paths are familiar. I could look around once more.","THINK");
        else insert.run(at(i),"tool",`Travel arrived at (${i%4===1?8:9}, 8) after 1 steps.`,"TRAVEL_OK");
      }
    }else if(scenario==="healthy-sketch"){
      const strokes=[[20,125,220,125],[65,125,78,95],[78,95,85,68],[145,126,146,80],[146,80,174,68],[80,90,55,78]]
        .map(([x,y,x2,y2])=>({points:[{x,y},{x:x2,y:y2}],color:"#547454",width:3}));
      sqlite.prepare("INSERT INTO nimo_sketches(id,title,intention,status,strokes_json,stroke_count) VALUES(1,?,?,'drawing',?,?)")
        .run("Two stems at the garden edge","Finish both leaf shapes and add a small accent; keep the background open.",JSON.stringify(strokes),strokes.length);
      insert.run(at(9),"tool","Started sketch #1: Two stems at the garden edge.","SKETCH_STARTED");
      insert.run(at(10),"tool","Saved three strokes to sketch #1.","SKETCH_DRAWN");
      insert.run(at(11),"tool","Saved three more strokes to sketch #1.","SKETCH_DRAWN");
    }else throw Error("Unknown fixture");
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
