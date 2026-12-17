import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {WORLD_OBJECTS}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const {publicWorldSnapshot}=await importTypeScript(new URL("../src/world/public-snapshot.ts",import.meta.url));
const {tick}=await loadWorldWorker();
const now=new Date("2026-12-17T10:00:00Z");
const after=ms=>new Date(now.getTime()+ms);
const firstGoal="Pause quietly beside the trees";
const rest=(goal=firstGoal,contract=null)=>({now:{choice:{action:"rest"},goal,intentDisposition:"keep"},next:[],doneWhen:contract});
const finishLine={outcomes:["rest"],stopAfter:5,at:null};

function fixture(t,{enabled=true,hunger=.4,rate=0}={}){
  t.mock.timers.enable({apis:["Date"],now});
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  sqlite.prepare("UPDATE world_settings SET hunger_rate=?").run(rate);
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.emotions.hunger',?,'$.lastTick',?),next_tick=?")
    .run(firstGoal,hunger,after(-35000).toISOString(),after(-300000).toISOString());
  const nook=WORLD_OBJECTS.find(o=>o.id==="garden_nook_001");
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(nook.x,nook.y+1);
  const env={DB,OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:"offline",
    BOUNDED_GOALS:"true",ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",COMPACT_CONTEXT:"true",
    STRUCTURED_THINKING:"true",EVIDENCE_IDS_IN_CONTEXT:"true",INTENTION_PROGRESS:"true",
    AGGREGATE_GOAL_PROGRESS:"true",WORLD_PROMPT_CACHE_PILOT:"true",SEATED_REST:String(enabled)};
  const src=readFileSync(new URL("../src/decision/world-prompt-pilot.ts",import.meta.url),"utf8");
  const digest=Uint8Array.from(Buffer.from(src.match(/DIGEST="([a-f0-9]{64})"/)[1],"hex"));
  const bytes=new TextEncoder().encode("Stable fixture instructions.");
  t.mock.method(crypto.subtle,"digest",async()=>digest.buffer);
  env.ARCHIVES={get:async()=>({size:bytes.length,arrayBuffer:async()=>bytes.buffer}),put:async()=>{}};
  const requests=[];
  const mock=fn=>t.mock.method(globalThis,"fetch",async(url,req)=>{
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    const p=JSON.parse(req.body);requests.push(p);
    const c=typeof p.input==="string"?JSON.parse(p.input.split("\n\n").find(v=>v.startsWith("{"))):JSON.parse(p.input.at(-1).content);
    const visitor=p.tools[0].name==="reply";
    const reply=fn(requests.length,c,visitor);
    return Response.json({output:[{type:"function_call",name:visitor?"reply":"decide_turn",arguments:JSON.stringify(reply)}]});
  });
  return {DB,sqlite,env,mock,requests,tick:()=>tick(env,false),state:()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state),
    rests:()=>sqlite.prepare("SELECT count(*) n FROM events WHERE action='RESTED'").get().n};
}

test("sit once, keep the visible seat without model calls, and require a real new sit for another receipt",async t=>{
  const f=fixture(t);
  f.mock((i,c)=>{
    if(i===1){assert.equal(c.benchRest,undefined);return rest(firstGoal,finishLine);}
    if(i===2){
      assert.equal(c.currentIntention,null);
      assert.equal(c.benchRest.reconsiderBecause,"check_in");
      return rest("Sit down again",finishLine);
    }
    if(i===3){
      assert.equal(c.benchRest.alreadySeated,true);
      return {now:{choice:{action:"write_document",path:"evening.txt",content:"The garden was quiet."},goal:c.currentIntention,intentDisposition:"keep"},next:[],doneWhen:null};
    }
    assert.equal(c.benchRest,undefined);
    return rest(c.currentIntention);
  });
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.state().currentGoal,null);
  assert.equal(f.state().lastBoundedGoal.status,"completed");
  const originalClosure=f.state().lastBoundedGoal;
  const energy=f.state().emotions.energy;
  assert.equal(f.rests(),1);
  assert.equal(f.state().benchSeat.reconsiderAt,after(900000).toISOString());
  t.mock.timers.tick(120000);
  assert.equal((await f.tick()).status,"seated_rest");
  assert.equal(f.requests.length,1);
  const publicView=await publicWorldSnapshot(f.DB,undefined,false,false,true);
  assert.equal(publicView.voluntaryBenchRest,true);
  assert.equal(publicView.world.state.benchSeat,undefined,"public snapshot does not disclose wake timers");
  assert.equal((await publicWorldSnapshot(f.DB)).voluntaryBenchRest,undefined);
  t.mock.timers.tick(780000);
  assert.match((await f.tick()).toolOutcome,/Already seated/);
  assert.equal(f.state().lastRestedAt,now.toISOString());
  assert.deepEqual(f.state().lastBoundedGoal,originalClosure);
  assert.equal(f.state().currentGoal,"Sit down again");
  assert.equal(f.state().intentionProgress.attempts.at(-1).status,"unchanged");
  assert.equal(f.rests(),1);
  t.mock.timers.tick(60000);
  assert.equal((await f.tick()).status,"seated_rest");
  t.mock.timers.tick(840000);
  assert.match((await f.tick()).toolOutcome,/evening\.txt/);
  assert.equal(f.state().benchSeat,undefined);
  assert.equal(f.state().lastRestedAt,null);
  t.mock.timers.tick(60000);
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.rests(),2);
  assert.equal(f.state().emotions.energy,energy);
});

test("a visitor wakes the seated state early",async t=>{
  const f=fixture(t);
  f.mock((i,c,visitor)=>{
    if(i===1)return rest(firstGoal,finishLine);
    assert.equal(visitor,true);
    assert.equal(c.benchRest.reconsiderBecause,"visitor");
    return {text:"Hello!",replyIntent:null,intentDisposition:"keep"};
  });
  assert.equal((await f.tick()).status,"ok");
  t.mock.timers.tick(60000);
  f.sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('visitor','VISITOR','Hello Nimo')").run();
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.requests.length,2);
  assert.equal(f.rests(),1);
  t.mock.timers.tick(60000);
  assert.equal((await f.tick()).status,"seated_rest","the same answered message does not wake Nimo again");
});

test("critical hunger wakes the seated state before its check-in without refilling energy",async t=>{
  const f=fixture(t,{hunger:.79,rate:.1});
  f.mock((i,c)=>{
    if(i===1)return rest(firstGoal,finishLine);
    assert.equal(c.benchRest.reconsiderBecause,"critical_hunger");
    assert.equal(c.criticalNeed,"fullness");
    return {}; // We test the scheduler and reason, not the model's choice.
  });
  assert.equal((await f.tick()).status,"ok");
  const energy=f.state().emotions.energy;
  t.mock.timers.tick(60000);
  assert.equal((await f.tick()).status,"model_error");
  assert.equal(f.requests.length,2);
  assert.equal(f.rests(),1);
  assert.equal(f.state().emotions.energy,energy);
});

test("flag off preserves ordinary repeated rest and pacing",async t=>{
  const f=fixture(t,{enabled:false});
  f.mock((i,c)=>{assert.equal(c.benchRest,undefined);return rest(firstGoal,finishLine);});
  assert.equal((await f.tick()).status,"ok");
  t.mock.timers.tick(120000);
  assert.equal((await f.tick()).status,"ok");
  assert.equal(f.requests.length,2);
  assert.equal(f.rests(),2);
  assert.equal(f.state().benchSeat,undefined);
});
