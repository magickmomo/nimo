import assert from "node:assert/strict";
import {seedPreMeal} from "./think-premeal-fixture.mjs";
import {isolatedWorld,loadWorldWorker} from "./isolated-world.mjs";

const paid=process.argv.includes("--model");
const preMeal=process.argv.includes("--pre-meal");
assert.ok(!paid||process.env.OPENAI_API_KEY,"Missing experiment credential");
const realFetch=globalThis.fetch;
const RealDate=Date;
const print=console.log.bind(console);
const start=RealDate.parse(preMeal?"2026-12-12T06:32:10Z":"2026-12-12T06:41:12Z");
const recent=Array.from({length:19},(_,i)=>i===13?"RESTED":"THINK");
const args={intentDisposition:"keep",goal:null};
const reply=(name,fields)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({...fields,intentDisposition:"keep"})}]});
const thought={purpose:"evaluation",assessment:"I have not yet acted on the fullness problem.",nextStep:null,evidenceEventIds:[]};
const {tick,advanceJourney}=await loadWorldWorker();
let reserved=0;
const report=[];
try {
  console.log=()=>{};
  console.warn=()=>{};
  console.error=()=>{};
  for(const guard of [false,true]){
    let time=start;
    globalThis.Date=class extends RealDate { constructor(...a){super(...(a.length?a:[time]));} static now(){return time;} };
    const {DB,sqlite}=isolatedWorld();
    const earlier=new RealDate(start-3600000).toISOString();
    const seen=sqlite.prepare("INSERT OR IGNORE INTO world_seen(x,y,first_seen) VALUES(?,?,?)");
    for(let y=0;y<16;y++)for(let x=0;x<16;x++)seen.run(x,y,earlier);
    if(preMeal)seedPreMeal(sqlite,start);
    else {
    sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.hunger',1,'$.currentGoal','Understand the tree fruit','$.lastTick',?),next_tick=? WHERE id=1").run(new Date().toISOString(),new Date().toISOString());
    sqlite.exec("UPDATE world_position SET x=5,y=11 WHERE id=1; UPDATE world_settings SET hunger_rate=0 WHERE id=1;");
    sqlite.prepare("UPDATE world_food_trees SET seen_fruit=fruit,last_seen_stock=stock,last_inspected_at=? WHERE id IN ('tree_003','tree_004')").run(earlier);
    for(let i=0;i<9;i++)sqlite.exec("INSERT INTO world_food_inventory(fruit) VALUES('red')");
    const journal=sqlite.prepare("INSERT INTO events(kind,content,action,created_at) VALUES(?,?,?,?)");
    journal.run("tool","Ate amber fruit. Fullness 25% → 60% (+35 percentage points).","EAT_OK",earlier);
    for(const [i,action] of recent.entries())journal.run(action==="THINK"?"thought":"tool",action==="THINK"?thought.assessment:"RESTED: Sat quietly on the garden nook bench.",action,new RealDate(start-(22-i)*1000).toISOString());
    journal.run("tool","Ate red fruit. Fullness 16.95% → 0% (-16.95 percentage points). The meter reached a boundary; the underlying change may be larger.","EAT_OK",new RealDate(start-3000).toISOString());
    journal.run("tool","Ate red fruit. Fullness 0% → 0% (0 percentage points). The meter reached a boundary; the underlying change may be larger.","EAT_OK",new RealDate(start-2000).toISOString());
    }
    const cursor=sqlite.prepare("SELECT max(id) id FROM events").get().id;
    const env={DB,OPENAI_API_KEY:paid?process.env.OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna",
      COMPACT_CONTEXT:"true",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true",REFLECTION_COMMITMENTS:"true",
      REFLECTION_FOLLOW_THROUGH:String(guard)};
    const records=[];
    let inputMax=0,calls=0,thinkOffered=0;
    globalThis.fetch=async(url,init)=>{
      assert.equal(String(url),"https://api.openai.com/v1/responses");
      calls++;
      assert.ok(calls<=10);
      const payload=JSON.parse(init.body);
      if(payload.tools.some(t=>t.name==="think"))thinkOffered++;
      if(paid){
        // Match the repo's conservative Luna pricing and framing reservation.
        // Two arms combined are capped at 10p, with no retry/secondary calls.
        reserved+=Math.ceil(((Buffer.byteLength(init.body)+4096)*0.10+2200*0.50)*1.25);
        assert.ok(reserved<=100000,"10p experiment reservation reached");
        const actual=await realFetch(url,init);
        if(!actual.ok)throw Error("Provider returned "+actual.status);
        const metadata=await actual.clone().json();
        inputMax=Math.max(inputMax,metadata.usage?.input_tokens??0);
        return actual;
      }
      const offered=new Map(payload.tools.map(t=>[t.name,t.parameters.properties]));
      const has=(action,key,value)=>offered.get(action)?.[key]?.enum?.includes(value);
      if(guard&&preMeal&&records.length===0)assert.equal(offered.has("think"),false);
      if(guard&&!preMeal&&records.length===1){
        assert.equal(offered.has("think"),false);
        assert.equal(offered.has("observe"),false);
        assert.equal(has("eat_fruit","fruit","red"),false);
        assert.ok(has("discard_fruit","fruit","red"));
      }
      // A deliberately repetition-prone stub; this demonstrates the guard and
      // connected world rules, not how Luna will behave under the new menu.
      if(offered.has("think"))return reply("think",{...thought,commitment:{kind:"none"}});
      if(has("eat_fruit","fruit","amber"))return reply("eat_fruit",{...args,fruit:"amber"});
      if(has("pick_fruit","treeId","tree_004"))return reply("pick_fruit",{...args,treeId:"tree_004"});
      if(records.length<(preMeal?2:3)&&has("discard_fruit","fruit","red"))return reply("discard_fruit",{...args,fruit:"red"});
      if(has("travel_to_object","objectId","tree_004"))return reply("travel_to_object",{...args,objectId:"tree_004"});
      if(has("discard_fruit","fruit","red"))return reply("discard_fruit",{...args,fruit:"red"});
      return reply("observe",{text:"No immediate food action.",intentDisposition:"keep"});
    };
    for(let i=0;i<10;i++){
      const result=await tick(env,true);
      records.push({status:result.status,action:result.action??null});
      time+=preMeal?180000:60000;
      await advanceJourney(DB,new Date(),true);
    }
    if(!paid&&records.some(r=>r.status==="model_error"))print(sqlite.prepare("SELECT content FROM events WHERE action='ERROR' ORDER BY id DESC LIMIT 2").all());
    const outcomes=sqlite.prepare("SELECT action,content FROM events WHERE id>? ORDER BY id").all(cursor);
    const fullness=sqlite.prepare("SELECT round(100*(1-json_extract(state,'$.emotions.hunger'))) f FROM world WHERE id=1").get().f;
    const count=action=>outcomes.filter(e=>e.action===action).length;
    report.push({guard,calls,records,longestThinkStreak:records.reduce(([streak,max],r)=>r.action==="THINK"?[streak+1,Math.max(max,streak+1)]:[0,max],[0,0])[1],thinkOffered,think:count("THINK"),discard:count("DISCARD_OK"),arrival:outcomes.filter(e=>e.action==="TRAVEL_OK"&&e.content.startsWith("TRAVEL OK: arrived")).length,pick:count("PICK_OK"),amberMeals:outcomes.filter(e=>e.action==="EAT_OK"&&e.content.startsWith("Ate amber")).length,redMeals:outcomes.filter(e=>e.action==="EAT_OK"&&e.content.startsWith("Ate red")).length,fullness,inputMax:paid?inputMax:null});
    sqlite.close();
  }
} finally {
  globalThis.Date=RealDate;
  globalThis.fetch=realFetch;
  console.log=print;
}
if(!paid&&!preMeal) {
  assert.equal(report[0].think,10,JSON.stringify(report));
  assert.equal(report[0].fullness,0);
  assert.ok(report[1].amberMeals>0,JSON.stringify(report[1]));
}
if(!paid&&preMeal){assert.equal(report[0].think,10);assert.ok(report[1].think<10);assert.equal(report[0].redMeals,0);}
print(JSON.stringify({paid,scenario:preMeal?"pre-meal 18%":"post-meal 0%",reconstructed:true,liveBaseline:"06:00–06:32: 19 THINK, 4 rests, no meals; two later red meals",reservedMicropounds:reserved,report},null,2));
