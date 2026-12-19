import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {isolatedWorld} from "./isolated-world.mjs";
import {allowance,replay} from "./production-replay.mjs";

const offline=process.argv.includes("--offline");
const total=10;
const remaining=allowance(total);
const conditions=[
  {label:"hungry", capturedAt:"2026-12-19T17:26:08.242Z",x:9,y:9,hunger:1,goal:null,event:"FLOWERS_PICKED",content:"Picked a wildflower; no seed this time."},
  {label:"just-fed",capturedAt:"2026-12-19T17:45:07.739Z",x:1,y:6,hunger:.01,goal:"Address critical fullness by eating available fruit.",event:"EAT_OK",content:"Ate amber fruit. Fullness 67.43% → 100% (+32.57 percentage points)."}
];
// Approximate archived starts: position, needs, bag makeup, observed trees,
// recent event and food facts. Unavailable production state is not exported.
function fixture(c){
  const dir=mkdtempSync(join(tmpdir(),"nimo-goals-"));
  const {sqlite:db}=isolatedWorld();
  try{
    db.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastTick',?,'$.emotions.hunger',?,'$.currentGoal',?)")
      .run(c.capturedAt,c.capturedAt,c.hunger,c.goal);
    db.prepare("UPDATE world_position SET x=?,y=?").run(c.x,c.y);
    db.prepare("INSERT OR REPLACE INTO nimo_sketchbook VALUES(1,?,'replay')").run(c.capturedAt);
    db.exec("UPDATE vending_state SET coins=3; INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',3),('crop',0),('crop',0),('crop',0),('crop',0); INSERT INTO wildflower_inventory(kind) VALUES('wildflower'),('wildflower'),('flower_seed'); INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES('wildflowers_10_10',9,9,2,0);");
    [0,2,1,2,1].forEach((stock,i)=>db.prepare("UPDATE world_food_trees SET seen_fruit=fruit,last_seen_stock=?,stock=?,last_inspected_at=? WHERE id=?").run(stock,stock,c.capturedAt,"tree_00"+(i+1)));
    db.prepare("INSERT INTO events(kind,action,created_at,content) VALUES('tool',?,?,?)").run(c.event,c.capturedAt,c.content);
    const add=db.prepare("INSERT INTO consolidated_memories_v2(subject,statement,category,confidence,status,created_at,updated_at,memory_kind) VALUES(?,?,'food',0.85,'established',?,?,'semantic')");
    add.run("food:amber_fruit_effectiveness_for_fullness_restoration","Ate amber fruit. Fullness 37.47% → 72.47% (+35 percentage points).",c.capturedAt,c.capturedAt);
    if(c.label==="just-fed")add.run("food:blue_fruit_zero_fullness","Ate blue fruit. Fullness 9.89% → 9.89% (0 percentage points).",c.capturedAt,c.capturedAt);
    const disk=join(dir,"clone.db");
    db.prepare("VACUUM INTO ?").run(disk);
    return execFileSync("python3",["-c","import sqlite3,sys; print('\\n'.join(sqlite3.connect(sys.argv[1]).iterdump()))",disk],{encoding:"utf8"});
  }finally{db.close();rmSync(dir,{force:true,recursive:true});}
}
const matrix=[];
for(const c of conditions){
  const sql=fixture(c);
  for(const arm of ["control","no-goal"]){
    const respond=offline?(p)=>{
      const u=JSON.parse(p.input.at(-1).content);
      if(arm==="no-goal"){
        assert.equal(Object.hasOwn(u,"currentIntention"),false);
        assert.equal(Object.hasOwn(u,"goalLimit"),false);
        assert.ok(p.tools[0].parameters.properties.now.anyOf.every(v=>!v.properties.action?.enum?.includes("update_intention")));
      }else assert.equal(u.currentIntention,c.goal);
      if(c.label==="hungry")assert.ok(u.needsPercent.fullness<=15);
      else assert.ok(u.needsPercent.fullness>=95);
      return {now:{action:"remember",text:"Offline probe.",intentDisposition:"keep"},next:[],doneWhen:null};
    }:undefined;
    const outcome=await replay({sql,capturedAt:c.capturedAt,arm,decisions:offline?2:10,respond,
      ...(offline?{}:{paidCapPence:total,sharedAllowance:remaining})});
    matrix.push({start:c.label,...outcome});
    if(offline)assert.equal(outcome.stop,"complete");
    if(outcome.stop==="unsettled"||outcome.stop==="cap")break;
  }
  if(matrix.some(x=>x.stop==="unsettled"||x.stop==="cap"))break;
}
assert.ok(remaining.total<=100000);
process.stdout.write(JSON.stringify({mode:offline?"scripted":"model",reconstructed:true,totalMicroGBP:remaining.total,matrix},null,2)+"\n");
