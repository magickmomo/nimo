import assert from "node:assert/strict";
import {test} from "node:test";
import {spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {replay} from "../scripts/production-replay.mjs";
const capturedAt="2026-12-26T08:00:00.000Z";
const config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
function snapshot(fuller=false){
 const dir=mkdtempSync(join(tmpdir(),"land-replay-")), {sqlite}=isolatedWorld();
 try{
  sqlite.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastTick',?,'$.emotions.hunger',0.1)").run(capturedAt,capturedAt);
  sqlite.exec("UPDATE vending_state SET coins=100; UPDATE world_position SET x=15,y=7;");
  if(fuller){
    sqlite.exec("INSERT INTO nimo_projects(title,objective,next_step,status) VALUES('Plant study','Observe flower regrowth and prepare notes','Check the flowers','active'),('Garden journal','Maintain a record of gardening experiments','Observe crop stages','paused')");
    for(let x=0;x<7;x++)sqlite.prepare("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES(?,?,0,3,0)").run("wildflowers_extra_"+x,x);
  }
  const path=join(dir,"copy.db");
  sqlite.prepare("VACUUM INTO ?").run(path);
  const dump=spawnSync("python3",["-c","import sqlite3,sys; print(chr(10).join(sqlite3.connect(sys.argv[1]).iterdump()))",path],{encoding:"utf8"});
  assert.equal(dump.status,0,dump.stderr);
  return dump.stdout;
 }finally{sqlite.close();rmSync(dir,{recursive:true,force:true});}
}
const context=req=>JSON.parse(Array.isArray(req.input)?req.input.findLast(m=>m.role==="user").content:req.input.slice(req.input.indexOf("\n\n{")+2));
const physical=(choice)=>({now:{choice,goal:null,intentDisposition:"keep"},next:[]});
const remember={now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},next:[]};
test("matched snapshot replay: optional expansion, acquisition and travel are distinct",async()=>{
 const sql=snapshot(), common={sql,capturedAt,testConfig:config,decisions:3};
 const control=await replay({...common,arm:"land-expansion-control",respond:req=>{
   assert.equal(context(req).adjacentLand,undefined);
   return remember;
 }});
 const decline=await replay({...common,arm:"land-expansion",respond:req=>{
   assert.ok(context(req).adjacentLand?.length===2);
   return remember;
 }});
 const acquire=await replay({...common,arm:"land-expansion",respond:(req,i)=>{
   if(i===1){assert.ok(context(req).availability.availableHere.includes("acquire_land"));return physical({action:"acquire_land",direction:"east"});}
   if(i===2){assert.deepEqual(context(req).ownedLand,["east"]);return physical({action:"travel_to",x:23,y:8});}
   return physical({action:"travel_to",x:16,y:8});
 }});
 assert.equal(control.stop,"complete");
 assert.equal(decline.stop,"complete");
 assert.equal(acquire.stop,"complete");
 assert.deepEqual(control.landExpansion.parcels,[]);
 assert.deepEqual(decline.landExpansion.parcels,[]);
 assert.equal(decline.landExpansion.coins,control.landExpansion.coins);
 assert.deepEqual(acquire.landExpansion.parcels,["east"]);
 assert.equal(acquire.landExpansion.coins,50);
 assert.equal(acquire.landExpansion.receipts,1);
 assert.equal(acquire.landExpansion.plots,6);
 assert.deepEqual({...acquire.landExpansion.position},{x:15,y:7});
 console.log("Land replay bytes",JSON.stringify({control:control.requests.map(r=>r.bytes),decline:decline.requests.map(r=>r.bytes),acquire:acquire.requests.map(r=>r.bytes)}));
});

 test("fuller matched snapshots retain existing projects and twelve patches without forcing purchase",async()=>{
 const sql=snapshot(true), common={sql,capturedAt,testConfig:config,decisions:1,respond:()=>remember};
 const baseline=await replay({...common,arm:"land-expansion-control"});
 const candidate=await replay({...common,arm:"land-expansion"});
 assert.equal(baseline.requests[0].projects,2);
 assert.equal(candidate.requests[0].projects,2);
 assert.equal(candidate.landExpansion.coins,baseline.landExpansion.coins);
 assert.deepEqual(candidate.landExpansion.parcels,[]);
 console.log("Fuller replay bytes",JSON.stringify({baseline:baseline.requests[0].bytes,candidate:candidate.requests[0].bytes}));
 });

test("hourly purchase completion requires owned land and an exact committed receipt",async()=>{
 const {matchesCompletionEvent}=await import("../src/decision/hourly-pursuit.mjs");
 const event={kind:"tool",action:"LAND_ACQUIRED",content:"Acquired the east 16×16 parcel for 50 coins; two soil plots, stone, shrubs and wildflowers are now accessible."};
 const requirement={action:"LAND_ACQUIRED",contains:"east"};
 assert.equal(matchesCompletionEvent(requirement,event,{perception:{land:[]}}),false);
 assert.equal(matchesCompletionEvent(requirement,event,{perception:{land:[{direction:"east"}]}}),true);
 assert.equal(matchesCompletionEvent({...requirement,contains:"south"},event,{perception:{land:[{direction:"east"}]}}),false);
});
