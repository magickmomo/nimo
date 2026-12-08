import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {isolatedWorld,loadWorldWorker} from "./isolated-world.mjs";
const scenarios={
  full_bag:{goal:"Gather fruit for future food needs.",action:"pick_fruit",failure:"WRITE FAILED: Your bag is full. Free one slot to pick fruit."},
  seed_money:{goal:"Sell both carried turnips at the shop and go to the vending machine to buy seeds.",action:"sell_item",failure:"The bag holds two turnips for sale."},
  empty_can:{goal:"Water the dry turnip plot.",action:"water_plot",failure:"WRITE FAILED: Your watering can is empty. Refill it at the well."},
};
const seedTime="2026-12-08T06:37:32.797Z";

const RealDate=Date;
function fixture(scenario){
  const {goal,action,failure}=scenarios[scenario];
  const w=isolatedWorld(),{sqlite}=w;
  sqlite.exec(`UPDATE world_control SET autonomous_enabled=1;
    UPDATE world_position SET x=1,y=6;
    UPDATE vending_state SET coins=6,inspected_at='2026-12-07';
    INSERT INTO world_food_inventory(fruit,picked_at) VALUES('amber','2026-12-08T06:05:29.462Z');
    INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',3),('crop',0);
    INSERT INTO wildflower_inventory(kind) VALUES('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower');`);
  const tree=sqlite.prepare("UPDATE world_food_trees SET seen_fruit=fruit, stock=?,last_seen_stock=?,last_inspected_at=? WHERE id=?");
  for(const [id,n] of [["tree_001",2],["tree_002",3],["tree_004",2],["tree_005",2]])tree.run(n,n,seedTime,id);
  const stamp=Date.parse(seedTime);
  if(scenario==="empty_can"){
    sqlite.exec(`UPDATE world_position SET x=10,y=9;
      DELETE FROM world_food_inventory;
      DELETE FROM wildflower_inventory;
      DELETE FROM garden_inventory WHERE kind!='watering_can';
      UPDATE garden_inventory SET water_units=0;`);
    sqlite.prepare("UPDATE garden_plots SET crop='turnip',planted_at=?,watered_at=NULL WHERE id='plot_001'").run(stamp-60_000);
  }
  if(scenario==="seed_money"){
    sqlite.exec(`UPDATE world_position SET x=11,y=3;
      DELETE FROM world_food_inventory;
      DELETE FROM wildflower_inventory;
      DELETE FROM garden_inventory;
      INSERT INTO garden_inventory(kind) VALUES ('crop'),('crop');`);
  }
  const attempts=Array.from({length:5},(_,i)=>{
    const r=sqlite.prepare("INSERT INTO events(created_at,kind,content,action) VALUES(?,'tool',?,'WRITE_ERROR')")
      .run(new RealDate(stamp-30_000*(5-i)).toISOString(),failure);
    return {tick:i+1,action,status:"failed",eventId:Number(r.lastInsertRowid),outcome:failure,intentionSince:0};
  });
  sqlite.prepare(`UPDATE world SET state=json_set(state,'$.emotions.hunger',0.34,'$.emotions.curiosity',0.94,
    '$.currentGoal',?,'$.lastTick',?,'$.tickCount',5,'$.intentionProgress',json(?)),next_tick=? WHERE id=1`)
    .run(goal,seedTime,JSON.stringify({since:0,attempts,lastTransition:null,familiarExplorationAttempts:65}),seedTime);
  return w;
}

const {tick}=await loadWorldWorker();
const encoder=createRequire(import.meta.url)(process.env.REPLAY_TOKENIZER).getEncoding("o200k_base");
const offline=process.argv.includes("--offline");
assert.ok(offline||process.env.OPENAI_API_KEY,"Missing test API credential");
const fetchReal=globalThis.fetch;
const log=console.log; console.log=()=>{}; console.warn=()=>{}; console.error=()=>{};
let attempted=0,reserved=0,sim=Date.parse(seedTime)+30_000;
let choice=null, succeeded=null, metered=0, maxTokens=0;
globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[sim]));}static now(){return sim;}};
const rows=[];
for(const scenario of ["empty_can"]){
  sim=Date.parse(seedTime)+30_000;
  const {DB,sqlite}=fixture(scenario);
  if(!offline)sqlite.exec("DELETE FROM garden_inventory WHERE kind='watering_can'; UPDATE world SET state=json_set(state,'$.currentGoal','Get a watering can from the well and fill it','$.intentionProgress',NULL);");
  const env={DB,OPENAI_API_KEY:offline?"offline":process.env.OPENAI_API_KEY,OPENAI_MODEL:"gpt-6-luna",
    ACTION_SEQUENCES:"true",FAST_ACTION_QUEUE:"true",COMPACT_CONTEXT:"true",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true"};
  globalThis.fetch=async(url,init)=>{
    const p=JSON.parse(init.body);
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    assert.equal(p.model,"gpt-6-luna");
    p.service_tier="default";
    if(!offline){
      p.tool_choice={type:"function",name:"plan_actions"};
      const [instructions,...context]=p.input.split("\n\n");
      p.input=[instructions+"\nFor this isolated capability test, the test goal is to go to the well and acquire a full watering can. Nimo has no watering can in his bag yet. Stop the plan once the can is filled. Use the available game actions, and use each of the three slots if required.",...context].join("\n\n");
    }
    const body=JSON.stringify(p);
    const est=encoder.encode(body).length+384;
    const reserve=Math.ceil(((Buffer.byteLength(body)+4096)*.125+p.max_output_tokens*.5)*1.25);
    assert.ok(est<=6000&&attempted<1&&reserved+reserve<=75_000);
    attempted++;reserved+=reserve;
    const response=offline?Response.json({output:[{type:"function_call",name:"plan_actions",arguments:JSON.stringify({
      first:"travel_to_object:well_001",next:[{action:"fill_can",target:"well_001",seed:null},{action:"travel_to_object",target:"plot_001",seed:null}]
    })}],usage:{input_tokens:est,output_tokens:110}}):
      await fetchReal(url,{...init,body,redirect:"error"});
    assert.ok(response.ok,"Luna returned non-success HTTP status");
    const payload=await response.clone().json();
    assert.ok(Number.isSafeInteger(payload.usage?.input_tokens)&&Number.isSafeInteger(payload.usage?.output_tokens),"Missing token usage");
    metered+=Math.ceil((payload.usage.input_tokens*.125+payload.usage.output_tokens*.5)*1.25);
    maxTokens=Math.max(maxTokens,payload.usage.input_tokens);
    assert.ok(payload.usage.input_tokens<=6000&&metered<=reserved,"Provider result outside bound");
    const fn=payload.output?.find(x=>x.type==="function_call");
    let a=null;try{a=JSON.parse(fn?.arguments??"null")}catch{}
    choice={name:fn?.name??null,length:fn?.name==="plan_actions"&&Array.isArray(a?.next)?1+a.next.length:null,
      steps:fn?.name==="plan_actions"&&Array.isArray(a?.next)?[String(a.first).slice(0,80),...a.next.map(s=>String(s.action).slice(0,40))]:null};
    return response;
  };
  const read=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  let streak=[],plannedCalls=0;
  for(let i=0;i<3;i++){
    const before=attempted; choice=null;
    const r=await tick(env);
    const pending=read().actionSequence?.remaining??[];
    const action=read().currentActivity;
    const good=r.status==="ok"&&r.action==="ACT"&&r.toolOutcome&&!/FAILED|ERROR/.test(r.toolOutcome);
    rows.push({scenario,choice,fromQueue:before===attempted&&!!good,action:good&&["fill_can","travel_to_object","water_plot","pick_fruit","eat_fruit","discard_wildflower","sell_item","confirm_sale"].includes(action)?action:null,pending:pending.length,status:r.status});
    if(choice?.length===3&&pending.length===2&&good){streak=[action];plannedCalls=attempted;}
    else if(streak.length&&before===attempted&&good&&pending.length===2-streak.length){streak.push(action);}
    else streak=[];
    if(streak.length===3&&plannedCalls===attempted){succeeded={scenario,steps:streak,providerCallsForPlan:1};break;}
    sim+=r.queuedNext?2000:30000;
  }
  sqlite.close();
  if(succeeded||attempted>=1)break;
}
log("LUNA_QUEUE_RESULT",JSON.stringify({offline,succeeded,attempted,meteredMicropounds:metered,maxTokens,rows}));
if(!succeeded)process.exitCode=2;
