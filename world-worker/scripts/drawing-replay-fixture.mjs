// Synthetic starting page. No production snapshot, private data or credentials.
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {isolatedWorld} from "./isolated-world.mjs";
export const capturedAt="2026-12-15T12:00:00.000Z";
export function drawingFixture({fuller=false,subject="pond"}={}){
 const dir=mkdtempSync(join(tmpdir(),"drawing-replay-"));
 const {sqlite}=isolatedWorld();
 try{
  sqlite.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastTick',?,'$.emotions.hunger',0.1)").run(capturedAt,capturedAt);
  sqlite.exec("UPDATE world_position SET x=4,y=4; UPDATE world_settings SET hunger_rate=0; UPDATE vending_state SET coins=0; INSERT INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,CURRENT_TIMESTAMP,'synthetic')");
  if(!["pond","botanical"].includes(subject))throw Error("Unknown art fixture");
  const strokes=subject==="botanical"?[{points:[[120,164],[119,128],[117,94],[115,65]],color:"#6a8b65",width:3},
    {points:[[120,128],[103,115],[81,112]],color:"#6a8b65",width:2}]:[{points:[[0,116],[70,105],[140,112],[240,105]],color:"#66799a",width:3},
    {points:[[0,132],[80,133],[160,128],[240,130]],color:"#546986",width:4}];
  sqlite.prepare("INSERT INTO nimo_sketches(id,title,intention,status,stroke_count,strokes_json,paper_color) VALUES(1,?,?, 'drawing',?,?,?)")
   .run(subject==="pond"?"Pond at dusk":"Botanical study",subject==="pond"?"A tree beside a quiet pond, with a reflection and dusk sky.":"An expressive close study of a wildflower, with a stem, petals, leaves and a sense of depth.",strokes.length,JSON.stringify(strokes),subject==="pond"?"#dddce9":"#faf5e9");
  sqlite.exec("INSERT INTO events(kind,action,content) VALUES('tool','SKETCH_DRAWN','Added 2 pencil strokes to sketch #1; total 2.')");
  if(fuller)sqlite.exec("UPDATE world_position SET x=7,y=4; UPDATE vending_state SET inspected_at=CURRENT_TIMESTAMP; INSERT INTO world_food_inventory(fruit) VALUES('amber'),('blue'); INSERT INTO nimo_projects(title,objective,next_step,status) VALUES('Study foliage','Learn how leaves vary','Observe leaves','paused')");
  const path=join(dir,"copy.db");
  sqlite.prepare("VACUUM INTO ?").run(path);
  const dump=spawnSync("python3",["-c","import sqlite3,sys; print('\\n'.join(sqlite3.connect(sys.argv[1]).iterdump()))",path],{encoding:"utf8"});
  if(dump.status!==0)throw Error("Could not export synthetic snapshot");
  return dump.stdout;
 }finally{sqlite.close();rmSync(dir,{recursive:true,force:true});}
}
