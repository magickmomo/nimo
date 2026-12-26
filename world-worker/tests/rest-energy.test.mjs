import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {finishRest,startRest,workCost}=await importTypeScript(new URL("../src/turn/rest-energy.ts",import.meta.url));
const {WORLD_OBJECTS}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const {beginSketch}=await importTypeScript(new URL("../src/sketchbook.ts",import.meta.url));
const {tick,default:worker}=await loadWorldWorker();
const now=new Date("2026-12-17T10:00:00Z");
const after=ms=>new Date(now.getTime()+ms);
const goal="Draw the trees by the nook";
const approximately=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test("nook recovery runs at 1.5× speed, caps elapsed time, and diminishes near full",()=>{
  const ordinary=startRest(now,false),nook=startRest(now,true);
  const energy=(pause,minutes,from=0.3)=>finishRest(pause,after(minutes*60000),from,true,false,false).energy;
  approximately(energy(ordinary,6),energy(nook,4));
  approximately(energy(nook,10),energy(nook,30));
  assert.equal(energy(nook,10,1),1);
  assert.ok(energy(ordinary,10,.2)-.2>energy(ordinary,10,.8)-.8);
  const first=energy(ordinary,3);
  approximately(energy(ordinary,6),energy(ordinary,3,first));
});
test("cost needs a recorded outcome or actual distance, and failures don't drain energy",()=>{
  assert.equal(workCost({action:"travel_to",event:"TRAVEL_START",failed:false}),0);
  assert.equal(workCost({action:"travel_to",event:"TRAVEL_OK",walkedSteps:4,failed:false}),0.01);
  assert.equal(workCost({action:"finish_sketch",event:"SKETCH_FINISHED",failed:false}),0);
  assert.ok(workCost({action:"draw_strokes",event:"SKETCH_DRAWN",drawMarks:3,failed:false})>0.01);
  assert.equal(workCost({action:"draw_strokes",event:"SKETCH_DRAWN",drawMarks:3,failed:true}),0);
});
const args=(choice,g=goal)=>({now:{choice,goal:g,intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null});
const mental=(action,text)=>({now:{action,text,intentDisposition:"keep",...(action==="reply"?{replyIntent:null}:{})},next:[],doneWhen:null,goalAssessment:null});
function fixture(t,{atNook=false,timed=true,energy=true,hunger=.4,rate=0}={}){
  t.mock.timers.enable({apis:["Date"],now});
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  sqlite.prepare("UPDATE world_settings SET hunger_rate=?").run(rate);
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.lastTick',?,'$.emotions.energy',.25,'$.emotions.hunger',?),next_tick=?")
    .run(goal,after(-35000).toISOString(),hunger,after(-300000).toISOString());
  if(atNook){
    const nook=WORLD_OBJECTS.find(o=>o.id==="garden_nook_001");
    sqlite.prepare("UPDATE world_position SET x=?,y=?").run(nook.x,nook.y+1);
  }
  const env={DB,OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:"offline",ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",
    WORLD_PROMPT_CACHE_PILOT:"true",STRUCTURED_THINKING:"true",EVIDENCE_IDS_IN_CONTEXT:"true",TIMED_REST:String(timed),WORK_ENERGY:String(energy),COMPACT_CONTEXT:"true",INTENTION_PROGRESS:"true"};
  const bytes=new TextEncoder().encode("Stable world instructions.");
  const source=readFileSync(new URL("../src/decision/world-prompt-pilot.ts",import.meta.url),"utf8");
  const digest=Uint8Array.from(Buffer.from(source.match(/DIGEST="([a-f0-9]{64})"/)[1],"hex"));
  t.mock.method(crypto.subtle,"digest",async()=>digest.buffer);
  env.ARCHIVES={get:async()=>({size:bytes.length,arrayBuffer:async()=>bytes.buffer}),put:async()=>{}};
  const requests=[];
  const mock=fn=>t.mock.method(globalThis,"fetch",async(url,req)=>{
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    const p=JSON.parse(req.body);requests.push(p);
    const context=typeof p.input==="string"?JSON.parse(p.input.split("\n\n").find(part=>part.startsWith("{"))):JSON.parse(p.input[2].content);
    const reply=fn(requests.length,context);
    const visiting=reply.now?.action==="reply";
    const {text,replyIntent,intentDisposition}=reply.now??{};
    return Response.json({output:[{type:"function_call",name:visiting?"reply":"decide_turn",arguments:JSON.stringify(visiting?{text,replyIntent,intentDisposition}:reply)}]});
  });
  return {DB,sqlite,env,mock,requests,tick:()=>tick(env,false),
    state:()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state)};
}
for(const [atNook,energy] of [[false,false],[false,true],[true,true]])test(`real Worker: timed pause (nook=${atNook}, energy=${energy})`,async t=>{
  const f=fixture(t,{atNook,energy});
  f.mock((i,x)=>{
    assert.equal(x.currentIntention,goal);
    if(i===1){
      assert.ok(x.availability.availableHere.includes("rest"));
      return args({action:"rest"});
    }
    assert.equal(x.rest.lastPause.endedBy,"elapsed");
    assert.equal(x.rest.lastPause.atNook,atNook);
    if(energy)assert.ok(x.rest.energyPercent>25);
    else assert.equal(x.rest.energyPercent,undefined);
    return mental("remember","Ready to resume.");
  });
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.state().restPause.atNook,atNook);
  assert.equal(f.state().lastRestedAt!==null,atNook);
  assert.equal(f.state().currentGoal,goal);
  t.mock.timers.tick(120000);
  assert.equal((await f.tick()).status,"resting");
  await Promise.all([f.tick(),f.tick()]);
  assert.equal(f.requests.length,1);
  t.mock.timers.tick(480000);
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.requests.length,2);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='RESTED'").get().n,1);
  assert.equal(f.state().restPause,undefined);
  assert.equal(f.state().lastRestRecap,undefined);
  approximately(f.state().emotions.energy,finishRest(startRest(now,atNook),after(600000),.25,energy,false,false).energy);
});
test("visitor interrupts a pause before it expires",async t=>{
  const f=fixture(t,{atNook:true});
  f.mock((i,x)=>i===1?args({action:"rest"}):(assert.equal(x.rest.lastPause.endedBy,"visitor"),mental("reply","Hello!")));
  assert.equal((await f.tick()).status,"ok");
  t.mock.timers.tick(60000);
  f.sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('visitor','VISITOR','Hello Nimo')").run();
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.requests.length,2);
  assert.equal(f.state().restPause,undefined);
  assert.equal(f.state().lastRestedAt,null);
  approximately(f.state().emotions.energy,finishRest(startRest(now,true),after(60000),.25,true,true,false).energy);
});
test("critical hunger interrupts the pause without a duplicate recovery if the decision fails",async t=>{
  const f=fixture(t,{atNook:true,hunger:.79,rate:.1});
  f.mock((i,x)=>{
    if(i===1)return args({action:"rest"});
    assert.equal(x.rest.lastPause.endedBy,"hunger");
    assert.equal(x.criticalNeed,"fullness");
    return {}; // Intentionally invalid provider reply.
  });
  assert.equal((await f.tick()).status,"ok");
  t.mock.timers.tick(60000);
  assert.equal((await f.tick()).status,"model_error");
  const settled=f.state().emotions.energy;
  assert.equal(f.state().restPause,undefined);
  assert.equal(f.state().lastRestRecap.endedBy,"hunger");
  t.mock.timers.tick(60000);
  assert.equal((await f.tick()).status,"model_error");
  assert.equal(f.state().emotions.energy,settled);
});
test("energy tracks strokes actually saved and the switches off preserve old rest behaviour",async t=>{
  const f=fixture(t,{atNook:true});
  f.sqlite.exec("INSERT INTO nimo_sketchbook VALUES(1,'2026-12-16','fixture')");
  await beginSketch(f.DB,"Study","Sketch trees");
  const id=f.sqlite.prepare("SELECT id FROM nimo_sketches").get().id;
  f.mock((i,x)=>{
    if(i===1)return args({action:"sketch",operation:"draw",target:id,strokes:[1,2].map(n=>({points:[[n,n],[20+n,30]],width:3,color:"#446644"}))});
    assert.equal(x.rest,undefined);
    return args({action:"rest"});
  });
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.sqlite.prepare("SELECT stroke_count n FROM nimo_sketches").get().n,2);
  approximately(f.state().emotions.energy,.25-.018);
  f.env.TIMED_REST="false";
  t.mock.timers.tick(60000);
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.state().restPause,undefined);
  approximately(f.state().emotions.energy,.25-.018);
});

test("legacy control still asks for a decision during the same 10-minute window",async t=>{
  const f=fixture(t,{atNook:true,timed:false,energy:false});
  f.mock((i,x)=>(assert.equal(x.rest,undefined),args({action:"rest"})));
  assert.equal((await f.tick()).status,"ok");
  t.mock.timers.tick(120000);
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.requests.length,2);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='RESTED'").get().n,2);
  assert.equal(f.state().emotions.energy,.25);
});

for(const atNook of [false,true])test(`full energy refuses a rest without closing its goal (nook=${atNook})`,async t=>{
  const f=fixture(t,{atNook});
  f.env.BOUNDED_GOALS="true";
  const restGoal="Take a quiet rest";
  f.sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.emotions.energy',1,'$.currentActivity','drawing')").run(restGoal);
  const feedback="You are well rested. Perhaps you can do something else.";
  f.mock((i,x)=>{
    assert.equal(x.rest.energyPercent,100);
    assert.equal(x.rest.blockedReason,feedback);
    assert.equal(x.currentIntention,restGoal);
    return i===1?{
      now:{choice:{action:"rest"},goal:restGoal,intentDisposition:"complete"},
      next:[],doneWhen:{outcomes:["rest"],stopAfter:5,at:null},
    }:mental("remember","I can do something else.");
  });
  const turn=await f.tick();
  assert.equal(turn.status,"ok");
  assert.equal(turn.toolOutcome,feedback);
  assert.equal(f.state().emotions.energy,1);
  assert.equal(f.state().restPause,undefined);
  assert.equal(f.state().currentActivity,"drawing");
  assert.equal(f.state().currentGoal,restGoal);
  assert.equal(f.state().lastBoundedGoal,undefined);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='RESTED'").get().n,0);
  assert.equal(f.sqlite.prepare("SELECT content FROM events WHERE action='REST_BLOCKED'").get().content,feedback);
  t.mock.timers.tick(60000);
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.requests.length,2,"blocked rest did not start a ten-minute wait");
});

test("a real rest satisfies its goal once and the next decision sees it closed",async t=>{
  const f=fixture(t,{atNook:true});
  f.env.BOUNDED_GOALS="true";
  const restGoal="Take a quiet rest";
  f.sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.emotions.energy',.985)").run(restGoal);
  f.mock((i,x)=>{
    if(i===1){
      assert.equal(x.rest.blockedReason,undefined);
      return {...args({action:"rest"},restGoal),doneWhen:{outcomes:["rest"],stopAfter:5,at:null}};
    }
    assert.equal(x.currentIntention,null);
    assert.equal(x.lastGoalResult.status,"completed");
    assert.equal(x.rest.energyPercent,100);
    assert.equal(x.rest.lastPause.endedBy,"elapsed");
    return args({action:"rest"},null); // A second rest at full energy is blocked.
  });
  assert.equal((await f.tick()).status,"ok");
  const receipt=f.sqlite.prepare("SELECT id FROM events WHERE action='RESTED'").get();
  assert.equal(f.state().lastBoundedGoal.status,"completed");
  assert.deepEqual(f.state().lastBoundedGoal.evidence,[receipt.id]);
  assert.equal(f.state().currentGoal,null);
  t.mock.timers.tick(600000);
  assert.equal((await f.tick()).toolOutcome,"You are well rested. Perhaps you can do something else.");
  assert.equal(f.state().emotions.energy,1);
  assert.equal(f.state().restPause,undefined);
  assert.deepEqual(f.state().lastBoundedGoal.evidence,[receipt.id]);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='RESTED'").get().n,1);
});

test("timed rest without the energy experiment still works at full energy",async t=>{
  const f=fixture(t,{energy:false});
  f.sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.energy',1)").run();
  f.mock((i,x)=>{
    assert.equal(x.rest.blockedReason,undefined);
    return args({action:"rest"});
  });
  assert.equal((await f.tick()).status,"ok");
  assert.ok(f.state().restPause);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='RESTED'").get().n,1);
});

test("full, owner and live snapshots report the same current energy",async t=>{
  const f=fixture(t,{atNook:true});
  f.env.WORLD_INTERNAL_SECRET="test-world";
  f.env.ARCHIVES=undefined;
  const routes=["/snapshot","/snapshot/owner","/snapshot/live"];
  const read=async path=>{
    const response=await worker.fetch(new Request("https://world.invalid"+path,{
      headers:{Authorization:"Bearer test-world"},
    }),f.env,{waitUntil(){}});
    assert.equal(response.status,200,path);
    return response.json();
  };
  for(const route of routes){
    const snapshot=await read(route);
    approximately(snapshot.energy,.25);
    assert.equal(snapshot.activeRest,null,route);
  }
  const pause=startRest(now,true);
  f.sqlite.prepare("UPDATE world SET state=json_set(state,'$.restPause',json(?))").run(JSON.stringify(pause));
  t.mock.timers.tick(120000);
  for(const route of routes){
    const snapshot=await read(route);
    approximately(snapshot.energy,finishRest(pause,after(120000),.25,true,false,false).energy);
    assert.deepEqual(snapshot.activeRest,{until:pause.until,atNook:true},route);
  }
  t.mock.timers.tick(480000);
  for(const route of routes) assert.equal((await read(route)).activeRest,null,route);
  f.env.WORK_ENERGY="false";
  f.env.CURIOSITY_ENABLED="false";
  for(const route of routes){
    const snapshot=await read(route);
    assert.equal(snapshot.energy,null,route);
    assert.equal(snapshot.curiosity,null,route);
  }
  f.env.CURIOSITY_ENABLED="true";
  for(const route of routes) assert.equal(typeof (await read(route)).curiosity,"number",route);
});
