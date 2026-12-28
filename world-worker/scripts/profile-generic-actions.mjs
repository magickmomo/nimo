// Offline only: captures real Worker requests using SQLite fixtures and a
// stubbed Responses endpoint. No credentials, network calls or live state.
// Install js-tiktoken separately or set NIMO_TOKENIZER to an absolute module path.
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const {isolatedWorld,loadWorldWorker}=await import("./isolated-world.mjs");
const {getEncoding}=await import(process.env.NIMO_TOKENIZER?pathToFileURL(process.env.NIMO_TOKENIZER):"js-tiktoken");
const enc=getEncoding("o200k_base");
const {tick}=await loadWorldWorker();
const config=Object.fromEntries([...readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8").matchAll(/^([A-Z_]+) = "([^"]*)"$/gm)].map(m=>m.slice(1)));
const fuller=`UPDATE world SET state=json_set(state,'$.currentGoal','Draw a map of the garden');
  UPDATE world_position SET x=7,y=4;
  UPDATE vending_state SET inspected_at=CURRENT_TIMESTAMP;
  INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture');
  INSERT INTO nimo_sketches(title,intention) VALUES ('Garden map','Draw the paths');
  INSERT INTO nimo_projects(title,objective,next_step) VALUES ('Map','Draw a garden map and record the features that change as flowers grow','Visit the well and compare the surroundings'),('Flowers','Investigate the flowers and make notes about their regrowth','Visit the flower patches, observe the changes and record findings');
  INSERT INTO events(kind,action,content) VALUES ('thought','THINK','How do the paths connect?');
  INSERT INTO garden_inventory(kind) VALUES ('watering_can'),('carrot_seeds'),('carrot'),('trowel');
  INSERT INTO world_food_inventory(fruit) VALUES('amber');
  UPDATE world_food_trees SET last_seen_stock=1,seen_fruit=fruit,last_inspected_at=CURRENT_TIMESTAMP;
  UPDATE garden_plots SET planted_at=0,watered_at=0;
  INSERT INTO consolidated_memories_v2(subject,statement,category,status,confidence) VALUES
    ('place:well','The well is the place to refill my watering can before watering the plots. I can check whether the surrounding paths remain accessible.','place','established',0.9),
    ('place:flower','The flowers are living things that regrow over time. The patch has a persistent location and identity.','place','established',0.9),
    ('project:map','My drawing studies use observations of the trees and paths; finish the map after comparing the canopy.','experience','established',0.9);`;
const encCount=v=>enc.encode(JSON.stringify(v)).length;
for(const scenario of ["shop","fuller","fuller-measured","fuller-hungry-measured","fuller-drawing-measured"]){
  {
    const {DB,sqlite}=isolatedWorld();
    sqlite.exec("UPDATE world_position SET x=10,y=4; UPDATE world_settings SET hunger_rate=0; UPDATE vending_state SET coins=20; UPDATE world SET state=json_set(state,'$.emotions.hunger',0.2)");
    for(let i=0;i<7;i++)sqlite.exec("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES('wildflowers_fixture_"+i+"',"+i+",0,3,0)");
    if(scenario!=="shop")sqlite.exec(fuller);
    if(scenario.includes("drawing")){
      const marks=[{points:[[0,116],[70,105],[140,112],[240,105]],color:"#66799a",width:3},{points:[[0,132],[80,133],[160,128],[240,130]],color:"#546986",width:4}];
      sqlite.prepare("UPDATE nimo_sketches SET strokes_json=?,stroke_count=? WHERE status='drawing'").run(JSON.stringify(marks),marks.length);
    }
    if(scenario.endsWith("measured")){
      if(scenario.includes("hungry"))sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.7)");
      for(const [i,[target,delta]] of [["amber",35],["blue",0],["red",-18]].entries()){
        const key=JSON.stringify(["eat_item",target,""]);
        sqlite.prepare("INSERT INTO action_outcomes VALUES(?,?,?,?)").run(key,i+1,79,JSON.stringify({action:"eat_item",target,result:"applied",changes:[{metric:"fullness",delta}]}));
        sqlite.prepare("INSERT INTO action_effects VALUES(?,?,?,?,?,?)").run(key,"fullness",79,79*delta,delta,delta);
      }
    }
    const env={...config,...(process.env.NIMO_PROFILE_PROGRAM==="true"?{DRAWING_PROGRAM_ENABLED:"true"}:{}),DB,OPENAI_API_KEY:"offline",API_BUDGET_ENABLED:"false",HOURLY_PURSUIT_ENABLED:"false"};
    let req;
    globalThis.fetch=async(_url,init)=>{req=JSON.parse(init.body);return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{action:"remember",text:"Observation",intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null})}]});};
    const result=await tick(env,true);
    assert.equal(result.status,"ok");
    console.log("PROFILE",scenario,result.status,encCount(req),"prefix",encCount({tools:req.tools,input:[req.input[0]]}),"suffix",encCount(req.input.slice(1)),"schema",encCount(req.tools));
    assert.ok(encCount(req)<=6000,"Generic input estimate must be within 6k");
    sqlite.close();
  }
}
