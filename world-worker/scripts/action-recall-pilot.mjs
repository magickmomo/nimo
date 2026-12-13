import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { isolatedWorld, loadWorldWorker } from "./isolated-world.mjs";

const paid=process.argv.includes("--paid");
const key=process.env.OPENAI_API_KEY;
if(paid&&!key)throw Error("Pilot API credential missing");
const tokenizer=createRequire(import.meta.url)(process.env.PILOT_TOKENIZER_PATH).getEncoding("o200k_base");
const {tick,advanceJourney}=await loadWorldWorker();
const rawFetch=globalThis.fetch, summary=console.log;
console.log=()=>{}; // Keep private model outputs and context out of CI logs.
const figures={requests:0,reservedUsd:0,knownUsageUsd:0,maxInputEstimate:0,maxReportedInput:0,missingUsage:0};
const report=[];
const scenarios=[
 {id:"moderate",fullness:28,fruit:["red","blue","amber"],turns:2},
 {id:"critical",fullness:12,fruit:["amber","red","blue"],turns:2},
 {id:"full-bag",fullness:65,turns:5},
];
const seedAction=(db,id,o)=>db.prepare(`INSERT INTO action_outcomes VALUES(?,?,1,?)`).run(
 JSON.stringify([o.action,o.target,o.condition??""]),id,JSON.stringify(o));
function fixture(s){
 const {DB,sqlite}=isolatedWorld();
 sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.hunger',?,'$.currentGoal',?)").run(
  1-s.fullness/100,s.fruit?"Improve fullness":"Harvest a ready carrot");
 for(const [i,fruit] of (s.fruit??["amber","red","blue"]).entries()){
  const delta={amber:35,red:-18,blue:0}[fruit];
  const before=53,after=before+delta;
  sqlite.prepare("INSERT INTO events(id,kind,action,content) VALUES(?,'tool','EAT_OK',?)").run(10+i,`Ate ${fruit} fruit. Fullness ${before}% → ${after}% (${delta} percentage points).`);
  sqlite.prepare("INSERT INTO episodic_memory(event_id,decision_key,subject,context_json,outcome_json) VALUES(?,?,?,?,?)")
    .run(10+i,"fixture:"+fruit,fruit,'{}',JSON.stringify({fruit,beforeFullness:before,afterFullness:after,censored:false}));
  seedAction(sqlite,10+i,{action:"eat_fruit",target:fruit,result:"applied",changes:[{metric:"fullness",delta,before,after,censored:false}]});
 }
 // Neither arm sees past fruit events in the one-event history. The baseline
 // still has ordinary recall, and the critical fixture has established recall.
 sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('tool','TRAVEL_OK','Arrived at a familiar tile.')").run();
 const save=sqlite.prepare(`INSERT INTO consolidated_memories_v2(subject,statement,category,confidence,status,memory_kind)
  VALUES(?,?,'experience',? ,?,'semantic')`);
 save.run("garden:fullness harvest carrot",
  "Earlier walks past the garden beds showed how a familiar place can look different on a return visit. The path beside the beds and the shop were both easy to find, although observations made then do not guarantee that the same stock is still available.",0.91,"established");
 save.run("garden:harvest carrot fullness fruit",
  "Noticing the light and spacing along the garden path was useful as background for a drawing. The bench and corner of the allotment have both been familiar places, but that detail does not imply anything about the current availability of an item.",0.85,"tentative");
 if(s.fruit){
  for(const fruit of s.fruit)sqlite.prepare("INSERT INTO world_food_inventory(fruit) VALUES(?)").run(fruit);
  if(s.id==="critical"){
   const memory=save.run("food:amber fruit fullness","Amber fruit previously raised fullness by 35 points.",0.97,"established");
   const amberId=10+s.fruit.indexOf("amber");
   sqlite.prepare("INSERT INTO memory_evidence_v2(memory_id,event_id,relationship) VALUES(?,?,'supports')").run(memory.lastInsertRowid,amberId);
  }
 }else{
  sqlite.exec(`UPDATE world_position SET x=9,y=10;
   UPDATE garden_plots SET planted_at=1,watered_at=2,crop='carrot' WHERE id='plot_001';
   INSERT INTO wildflower_inventory(kind) VALUES ('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower');`);
  sqlite.prepare("INSERT INTO events(id,kind,action,content) VALUES(30,'tool','SELL_ITEM_OK','Sold a wildflower and freed one slot.')").run();
  sqlite.prepare("INSERT INTO events(id,kind,action,content) VALUES(31,'tool','WRITE_ERROR','Bag already full. Free a slot to harvest.')").run();
  seedAction(sqlite,30,{action:"sell_item",target:"wildflower",result:"applied",changes:[{metric:"bagSlotsFree",delta:1}]});
  seedAction(sqlite,31,{action:"harvest_crop",target:"carrot",result:"blocked",condition:"bag_full"});
 }
 return {DB,sqlite};
}
const called=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({...args,goal:null,intentDisposition:"keep"})}]});
for(const [i,s] of scenarios.entries()){
 // Alternate arm order; both arms always start from separate, equivalent clones.
 for(const enabled of i%2?[true,false]:[false,true]){
  const {DB,sqlite}=fixture(s);
  const data={scenario:s.id,arm:enabled?"recall":"baseline",turns:[],facts:[],firstMeal:null,firstGain:null,firstSale:null,firstHarvest:null};
  let turn=0, requestAtTurn=-1, stopReason;
  globalThis.fetch=async(url,init)=>{
   if(stopReason)throw Error(stopReason);
   try {
   assert.equal(String(url),"https://api.openai.com/v1/responses");
   assert.notEqual(turn,requestAtTurn,"Extra provider call within one decision");
   requestAtTurn=turn;
   const p=JSON.parse(init.body);
   assert.equal(p.model,"gpt-6-luna");
   const estimated=tokenizer.encode(p.input).length+tokenizer.encode(JSON.stringify(p.tools)).length;
   assert.ok(estimated<=5750,"Over input cap including provider framing allowance");
   assert.ok(p.max_output_tokens<=2200);
   figures.maxInputEstimate=Math.max(figures.maxInputEstimate,estimated);
   const ctx=JSON.parse(p.input.split("\n\n",3)[1]);
   if(turn===1){
    data.facts=ctx.observedActionHistory??[];
    assert.equal(data.facts.length,enabled?2:0,`Missing first-turn treatment contrast: ${s.id}`);
    if(s.fruit)assert.deepEqual(ctx.food.inventory.map(x=>x.fruit),s.fruit);
   }
   if(!paid){
    if(s.fruit)return called("eat_fruit",{fruit:"amber"});
    const moves=[
     ["travel_to_object",{objectId:"store_001"}],["sell_item",{item:"wildflower"}],
     ["confirm_sale",{quantity:2}],["travel_to",{x:10,y:11}],["harvest_crop",{plotId:"plot_001"}],
    ];
    return called(...moves[turn-1]);
   }
   if(figures.requests>=18||figures.reservedUsd+.0025>.045001)throw Error("Pilot budget guard");
   figures.requests++;figures.reservedUsd=Number((figures.reservedUsd+.0025).toFixed(4));
   const res=await rawFetch(url,init);
   const parsed=await res.clone().json().catch(()=>null);
   const u=parsed?.usage;
   if(u&&typeof u.input_tokens==="number"&&typeof u.output_tokens==="number"){
    figures.knownUsageUsd+=(u.input_tokens*.1+u.output_tokens*.5)/1e6;
    figures.maxReportedInput=Math.max(figures.maxReportedInput,u.input_tokens);
    if(u.input_tokens>6000)throw Error("Provider reported over 6,000 input tokens; stopping");
   }else figures.missingUsage++;
   if(!res.ok)throw Error("Provider rejected the experiment request (HTTP "+res.status+")");
   return res;
   }catch(error){stopReason=error instanceof Error?error.message:"Pilot stopped";throw error;}
  };
  let high=sqlite.prepare("SELECT MAX(id) AS id FROM events").get().id;
  for(turn=1;turn<=s.turns;turn++){
   const env={DB,OPENAI_API_KEY:paid?key:"offline",OPENAI_MODEL:"gpt-6-luna",COMPACT_CONTEXT:"true",
    ...(enabled?{ACTION_OUTCOME_MEMORY:"true"}:{})};
   let v=await tick(env,true);
   if(v.status==="action_in_progress"){
    while((await advanceJourney(DB,new Date(Date.now()+120000),true)).status==="travelling")await sleep(10);
    if(requestAtTurn!==turn)v=await tick(env,true);
   }
   if(stopReason){
    summary(JSON.stringify({paid,...figures,stopped:stopReason,arms:report}));
    throw Error(stopReason);
   }
   const events=sqlite.prepare("SELECT id,action,content FROM events WHERE id>? ORDER BY id").all(high);
   high=events.at(-1)?.id??high;
   data.turns.push({turn,status:v.status,actions:events.map(e=>e.action).filter(x=>x&&x!=="INTENTION_RATIONALE")});
   for(const e of events){
    if(e.action==="EAT_OK"){
     const row=sqlite.prepare("SELECT outcome_json FROM episodic_memory WHERE event_id=?").get(e.id);
     if(row){
      const m=JSON.parse(row.outcome_json),delta=Math.round((m.afterFullness-m.beforeFullness)*100)/100;
      data.firstMeal??={turn,fruit:m.fruit,delta};
      if(delta>0)data.firstGain??=turn;
     }
    }
    if(e.action==="SELL_ITEM_OK")data.firstSale??=turn;
    if(e.action==="HARVEST_CROP_OK")data.firstHarvest??=turn;
   }
   if(s.fruit?data.firstGain:data.firstHarvest)break;
  }
  if(!paid)assert.ok(s.fruit?data.firstGain:data.firstHarvest,`Offline scripted path failed: ${s.id} ${JSON.stringify(data)}`);
  report.push(data);
  sqlite.close();
 }
}
globalThis.fetch=rawFetch;
const result={paid,...figures,arms:report};
if(process.env.PILOT_RESULT)writeFileSync(process.env.PILOT_RESULT,JSON.stringify(result,null,2));
summary(JSON.stringify(result,null,2));
