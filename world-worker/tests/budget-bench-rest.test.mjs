import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick,advanceJourney}=await loadWorldWorker();
const now="2026-12-09T14:00:00Z";
function setup(t,charge,position){
  t.mock.timers.enable({apis:["Date"],now:new Date(now)});
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  sqlite.prepare("INSERT INTO api_budget_totals(period,purpose,charged) VALUES('2026-12-09','cognition',?)").run(charge);
  sqlite.exec("UPDATE world SET next_tick='2026-12-09T13:59:00Z', state=json_set(state,'$.lastTick','2026-12-09T13:59:00Z') WHERE id=1");
  if(position)sqlite.prepare("UPDATE world_position SET x=?,y=? WHERE id=1").run(position.x,position.y);
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{
    calls++;
    return Response.json({output:[{type:"function_call",name:"remember",arguments:'{"text":"The garden is quiet.","intentDisposition":"keep"}'}]});
  });
  const env={DB,API_BUDGET_ENABLED:"true",OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna",COMPACT_CONTEXT:"true"};
  return {sqlite,run:()=>tick(env),calls:()=>calls,
    world:()=>sqlite.prepare("SELECT next_tick,state FROM world WHERE id=1").get(),
    journey:()=>sqlite.prepare("SELECT status,path,step_index,step_ms FROM world_journey WHERE id=1").get(),
    rests:()=>sqlite.prepare("SELECT content FROM events WHERE action='RESTED' ORDER BY id").all()};
}

test("exhaustion scripts one timed walk and invokes ordinary Rest, without a model request",async t=>{
  const f=setup(t,250000);
  const before=JSON.parse(f.world().state);
  assert.equal((await f.run()).status,"action_in_progress");
  assert.equal(f.calls(),0);
  assert.equal((await f.run()).status,"action_in_progress");
  const moving=f.journey();
  assert.equal(moving.status,"travelling");
  const path=JSON.parse(moving.path);
  assert.ok(path.length>2);
  assert.equal(f.rests().length,0);
  t.mock.timers.tick(moving.step_ms);
  assert.equal((await f.run()).status,"action_in_progress");
  assert.equal(f.journey().step_index,1);
  t.mock.timers.tick(moving.step_ms*(path.length-2));
  await f.run();
  const position=f.sqlite.prepare("SELECT x,y FROM world_position WHERE id=1").get();
  assert.ok([11,12].some(y=>Math.abs(position.x-5)+Math.abs(position.y-y)===1));
  assert.ok(!(position.x===5&&[11,12].includes(position.y)));
  assert.equal(f.journey().status,"idle");
  assert.equal(f.rests()[0]?.content,"RESTED: Sat quietly on the garden nook bench.");
  const seated=JSON.parse(f.world().state);
  assert.equal(seated.budgetPause.benchRest,"seated");
  assert.equal(seated.currentActivity,"resting");
  assert.equal(seated.lastRestedAt,new Date().toISOString());
  assert.deepEqual(seated.emotions,before.emotions);
  assert.equal(seated.lastTick,before.lastTick);
  assert.equal((await f.run()).status,"budget_wait");
  assert.equal(f.rests().length,1);
  t.mock.timers.setTime(Date.parse("2026-12-09T22:05:00Z"));
  assert.equal((await f.run()).status,"sleeping");
  assert.equal(JSON.parse(f.world().state).budgetPause.benchRest,"seated");
  assert.equal(f.calls(),0);
  t.mock.timers.setTime(Date.parse("2026-12-10T07:00:00Z"));
  await f.run();
  assert.equal(f.calls(),1);
  assert.equal(JSON.parse(f.world().state).budgetPause,undefined);
  assert.equal(f.rests().length,1);
});

test("an exhausted Nimo already next to the nook rests once without a walk",async t=>{
  const f=setup(t,250000,{x:4,y:12});
  await f.run();
  await f.run();
  await f.run();
  assert.equal(f.journey().status,"idle");
  assert.equal(f.rests().length,1);
  assert.equal(f.calls(),0);
});

test("temporary pacing does not start a scripted walk or rest",async t=>{
  const f=setup(t,160000);
  assert.equal((await f.run()).status,"budget_wait");
  assert.equal(JSON.parse(f.world().state).budgetPause.status,"paced");
  assert.equal(f.journey().status,"idle");
  assert.equal(f.rests().length,0);
  assert.equal(f.calls(),0);
});

test("the owner can pause an exhausted Nimo before the scripted walk starts",async t=>{
  const f=setup(t,250000,{x:4,y:12});
  await f.run();
  f.sqlite.exec("UPDATE world_control SET autonomous_enabled=0 WHERE id=1");
  assert.equal((await f.run()).status,"sleeping");
  assert.equal(f.journey().status,"idle");
  assert.equal(f.rests().length,0);
  assert.equal(f.calls(),0);
});

test("an expired budget pause from an older Worker does not create a morning rest",async t=>{
  const f=setup(t,0,{x:4,y:12});
  f.sqlite.exec(`UPDATE world SET state=json_set(state,'$.budgetPause',
    json('{"startedAt":"2026-12-08T21:00:00Z","retryAt":"2026-12-09T00:00:00Z","status":"exhausted"}'))
    WHERE id=1`);
  await f.run();
  assert.equal(f.journey().status,"idle");
  assert.equal(f.rests().length,0);
  assert.equal(f.calls(),1);
});


test("an old route through the second bench tile is cancelled before entering",async t=>{
 const f=setup(t,0,{x:4,y:11});
 f.sqlite.prepare("UPDATE world_journey SET status='travelling',path=?,step_index=0,started_at=? WHERE id=1")
  .run(JSON.stringify([{x:4,y:11},{x:5,y:11},{x:6,y:11}]),"2026-12-09T13:58:00Z");
 const {sqliteAdapter}=await import("../scripts/isolated-world.mjs");
 const r=await advanceJourney(sqliteAdapter(f.sqlite),new Date(now),true);
 assert.equal(r.status,"idle");
 const position=f.sqlite.prepare("SELECT x,y FROM world_position WHERE id=1").get();
 assert.deepEqual({...position},{x:4,y:11});
});

test("an existing position under the bench is recovered onto adjacent grass before normal Rest",async t=>{
 const f=setup(t,250000,{x:5,y:11});
 await f.run();
 await f.run();
 const position=f.sqlite.prepare("SELECT x,y FROM world_position WHERE id=1").get();
 assert.deepEqual({...position},{x:6,y:11});
 assert.equal(f.rests().length,1);
 assert.equal(f.calls(),0);
});
