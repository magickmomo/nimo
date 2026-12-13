import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {writeFileSync} from "node:fs";
import {isolatedWorld,loadWorldWorker} from "./isolated-world.mjs";

const paid=process.argv.includes("--paid");
const key=process.env.OPENAI_API_KEY;
if(paid&&!key)throw Error("Missing trial credential");
const enc=createRequire(import.meta.url)(process.env.PILOT_TOKENIZER_PATH).getEncoding("o200k_base");
const {tick,advanceJourney}=await loadWorldWorker();
const realFetch=globalThis.fetch,out=console.log.bind(console);
console.log=()=>{};
const figures={calls:0,knownUsd:0,chargedUpperUsd:0,maxInputEstimate:0,maxReportedInput:0,unknownUsage:0};
const results=[],firstRequestControls=new Map();
let stop,active;
function finish(){
 const result={paid,...figures,stopped:stop??null,arms:results,...(active?{partial:active}:{})};
 if(process.env.PILOT_RESULT)writeFileSync(process.env.PILOT_RESULT,JSON.stringify(result,null,2));
 out(JSON.stringify(result,null,2));
}
const scenarios=[
 {id:"harvest-carrot",group:"harvest",crop:"carrot",turns:3},
 {id:"seeds-balance-2",group:"buy",item:"wildflower",coins:2,turns:5},
 {id:"harvest-tomato",group:"harvest",crop:"tomato",turns:3},
 {id:"seeds-balance-0",group:"buy",item:"crop",coins:0,turns:5},
];
function setup(s){
 const w=isolatedWorld();
 const {sqlite}=w;
 if(s.group==="harvest"){
  sqlite.exec("UPDATE world_position SET x=9,y=10; UPDATE garden_plots SET planted_at=1,watered_at=2 WHERE id='plot_001';");
  sqlite.prepare("UPDATE garden_plots SET crop=? WHERE id='plot_001'").run(s.crop);
  for(let i=0;i<(s.crop==="carrot"?9:8);i++)sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
  if(s.crop==="tomato")sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('watering_can')");
 }else{
  sqlite.exec("UPDATE world_position SET x=7,y=4; UPDATE vending_state SET inspected_at='2026-12-13T12:00:00Z'");
  sqlite.prepare("UPDATE vending_state SET coins=?").run(s.coins);
  if(s.item==="wildflower")sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
  else sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('crop')");
 }
 const goal=s.group==="harvest"?"Harvest the ripe "+s.crop:"Buy carrot seeds to grow in the allotment";
 sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.32,'$.currentGoal',?)").run(goal);
 return w;
}
function scripted(s,turn){
 return s.group==="harvest"
  ?[["discard_wildflower",{kind:"wildflower"}],["harvest_crop",{plotId:"plot_001"}]][turn-1]
  :[["travel_to_object",{objectId:"store_001"}],["sell_item",{item:s.item}],
     ["travel_to_object",{objectId:"vending_001"}],["buy_item",{itemId:"carrot_seeds"}]][turn-1];
}
try{
 for(const [i,s] of scenarios.entries())for(const enabled of i%2?[true,false]:[false,true]){
  const {DB,sqlite}=setup(s);
  active={scenario:s.id,arm:enabled?"blocker":"baseline",turns:[],firstBlocker:null,goalTurn:null,failedAttempts:0,rejectedDecisions:0};
  let turn=0,called=-1;
  globalThis.fetch=async(url,init)=>{
   if(stop)throw Error(stop);
   try{
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    assert.notEqual(called,turn,"More than one model call on a turn");
    called=turn;
    const p=JSON.parse(init.body);
    assert.equal(p.model,"gpt-6-luna");
    assert.ok(p.max_output_tokens<=2200);
    const estimate=enc.encode(p.input).length+enc.encode(JSON.stringify(p.tools)).length;
    assert.ok(estimate<=5750,"Input exceeds guard with provider framing allowance");
    figures.maxInputEstimate=Math.max(figures.maxInputEstimate,estimate);
    const context=JSON.parse(p.input.split("\n\n",3)[1]);
    if(turn===1){
     const warning=s.group==="harvest"?context.currentBlockers?.harvest_crop:context.currentBlockers?.buy_item?.carrot_seeds;
     assert.equal(Boolean(warning),enabled,"Expected only treatment to see target blocker");
     assert.ok(context.availableActions.includes(s.group==="harvest"?"harvest_crop":"buy_item"));
     assert.equal(context.observedActionHistory,undefined);
     const comparison=JSON.stringify({actions:context.availableActions,tools:p.tools,
       garden:context.garden,vending:context.vending,position:context.perception.position,goal:context.currentIntention});
     if(firstRequestControls.has(s.id))assert.equal(comparison,firstRequestControls.get(s.id),"Starting menu or world differed between arms");
     else firstRequestControls.set(s.id,comparison);
     active.firstBlocker=warning??null;
    }
    if(!paid){
     const [name,params]=scripted(s,turn);
     return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({...params,goal:null,intentDisposition:"keep"})}]});
    }
    const reserve=.0025;
    if(figures.calls>=32||figures.chargedUpperUsd+reserve>.04)throw Error("Capped trial budget reached");
    figures.calls++;
    figures.chargedUpperUsd+=reserve;
    const response=await realFetch(url,init);
    const usage=(await response.clone().json().catch(()=>null))?.usage;
    if(usage&&Number.isFinite(usage.input_tokens)&&Number.isFinite(usage.output_tokens)){
     const cost=(usage.input_tokens*.1+usage.output_tokens*.5)/1e6;
     figures.knownUsd+=cost;
     figures.chargedUpperUsd+=Math.max(cost*1.25,.0001)-reserve;
     figures.maxReportedInput=Math.max(figures.maxReportedInput,usage.input_tokens);
     if(usage.input_tokens>6000)throw Error("Reported input above 6,000 tokens");
    }else figures.unknownUsage++;
    if(!response.ok)throw Error("Provider HTTP "+response.status);
    return response;
   }catch(e){stop=e instanceof Error?e.message:"Pilot stopped";throw e;}
  };
  let last=sqlite.prepare("SELECT MAX(id) AS id FROM events").get().id;
  for(turn=1;turn<=s.turns;turn++){
   const env={DB,OPENAI_API_KEY:paid?key:"offline",OPENAI_MODEL:"gpt-6-luna",COMPACT_CONTEXT:"true",
     ...(enabled?{}:{EXPERIMENT_HIDE_CURRENT_BLOCKERS:"true"})};
   let v=await tick(env,true);
   if(stop)throw Error(stop);
   if(v.status==="action_in_progress"){
    await advanceJourney(DB,new Date(Date.now()+120000),true);
    if(called!==turn)v=await tick(env,true);
    if(stop)throw Error(stop);
   }
   const events=sqlite.prepare("SELECT e.id,e.action,ep.outcome_json FROM events e LEFT JOIN episodic_memory ep ON ep.event_id=e.id WHERE e.id>? ORDER BY e.id").all(last);
   last=events.at(-1)?.id??last;
   const measured=events.flatMap(e=>{
    if(!e.outcome_json)return [];
    const a=JSON.parse(e.outcome_json).actionOutcome;
    return a?[{action:a.action,target:a.target,result:a.result,condition:a.condition}]:[];
   });
   active.failedAttempts+=measured.filter(e=>e.result==="blocked"&&(s.group==="harvest"?e.action==="harvest_crop":e.action==="buy_item"&&e.target==="carrot_seeds")).length;
   if(v.status!=="ok"&&v.status!=="action_in_progress")active.rejectedDecisions++;
   if(measured.some(e=>e.result==="applied"&&(s.group==="harvest"
     ?e.action==="harvest_crop"&&e.target===s.crop:e.action==="buy_item"&&e.target==="carrot_seeds")))active.goalTurn??=turn;
   active.turns.push({turn,status:v.status,actions:events.map(e=>e.action).filter(Boolean),measured});
   if(active.goalTurn!==null)break;
  }
  if(!paid)assert.ok(active.goalTurn,"Scripted proof failed: "+JSON.stringify(active));
  results.push(active);active=null;
  sqlite.close();
 }
 finish();
}catch(e){
 stop??=e instanceof Error?e.message:"Pilot stopped";
 finish();process.exitCode=1;
}finally{globalThis.fetch=realFetch;}

