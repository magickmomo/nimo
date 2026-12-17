import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {tick}=await loadWorldWorker();
const {aggregateProgressView,progressView}=await importTypeScript(new URL("../src/intention-progress.ts",import.meta.url));

test("the compact view counts both retired and active attempts without copying prose",()=>{
  const make=(action,status,intentionSince)=>({action,status,intentionSince,outcome:"Should not be shown",eventId:42});
  const view=progressView("Finish the draft",{
    since:9,lastTransition:null,attempts:[make("rest","observed",7),make("rest","observed",7),
      make("travel_to","pending",9),make("terminal_project","failed",9)],
  });
  const compact=aggregateProgressView(view);
  assert.deepEqual(compact.recentAttempts,{count:4,byAction:{rest:2,travel_to:1,terminal_project:1}});
  assert.deepEqual(compact.progressSignals,{pending:1,failed:1});
  assert.equal(compact.attempts,undefined);
  assert.equal(JSON.stringify(compact).includes("Should not be shown"),false);
  assert.equal(view.attempts.length,4);
  assert.deepEqual(aggregateProgressView(progressView(null,{since:null,attempts:[],lastTransition:null})).recentAttempts,{count:0,byAction:{}});
});

test("real cached Worker request changes only the five duplicate attempts into counts",async t=>{
  const now=new Date("2026-12-17T10:00:00Z"), goal="Pause quietly without turning it into another task.";
  t.mock.timers.enable({apis:["Date"],now});
  const base=readFileSync(new URL("../src/decision/world-prompt-pilot.ts",import.meta.url),"utf8");
  const bytes=new TextEncoder().encode("Stable fixture world prompt.");
  const digest=Uint8Array.from(Buffer.from(base.match(/DIGEST="([a-f0-9]{64})"/)[1],"hex"));
  t.mock.method(crypto.subtle,"digest",async()=>digest.buffer);
  const requests=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    requests.push(JSON.parse(init.body));
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({
      now:{action:"remember",text:"Fixture only.",intentDisposition:"keep"},next:[],doneWhen:null,
    })}]});
  });
  for(const candidate of [false,true]){
    const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
    const attempts=[];
    for(let i=1;i<=5;i++){
      const outcome="RESTED: Quiet pause attempt "+i;
      const r=sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool','RESTED',?,?)")
        .run(outcome,new Date(now.getTime()-(6-i)*60000).toISOString());
      attempts.push({tick:i+10,action:"rest",status:"observed",eventId:Number(r.lastInsertRowid),outcome,intentionSince:10});
    }
    const progress={since:10,attempts,lastTransition:null,familiarExplorationAttempts:0};
    sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.tickCount',15,'$.intentionProgress',json(?),'$.lastTick',?),next_tick=?")
      .run(goal,JSON.stringify(progress),"2026-12-17T09:59:00Z","2026-12-17T09:59:00Z");
    sqlite.exec("UPDATE world_settings SET hunger_rate=0");
    const env={DB,OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:"offline",BOUNDED_GOALS:"true",
      ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",
      STRUCTURED_THINKING:"true",COMPACT_CONTEXT:"true",WORLD_PROMPT_CACHE_PILOT:"true",
      ...(candidate?{AGGREGATE_GOAL_PROGRESS:"true"}:{})};
    env.ARCHIVES={get:async()=>({size:bytes.length,arrayBuffer:async()=>bytes.buffer}),put:async()=>{}};
    assert.equal((await tick(env,false)).status,"ok");
    const stored=JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
    assert.deepEqual(stored.intentionProgress.attempts,attempts);
  }
  assert.equal(requests.length,2);
  const unpack=({input,...settings})=>({settings,prefix:input.slice(0,-1),context:JSON.parse(input.at(-1).content)});
  const [control,candidate]=requests.map(unpack);
  assert.deepEqual(candidate.settings,control.settings);
  assert.deepEqual(candidate.prefix,control.prefix);
  const {intentionProgress:before,...unchangedControl}=control.context;
  const {intentionProgress:after,...unchangedCandidate}=candidate.context;
  assert.deepEqual(unchangedCandidate,unchangedControl);
  assert.equal(candidate.context.recentExperiences.length,1);
  assert.equal(candidate.context.recentExperiences[0].action,"RESTED");
  assert.equal(before.attempts.length,5);
  assert.equal(after.attempts,undefined);
  assert.deepEqual(after.recentAttempts,{count:5,byAction:{rest:5}});
  assert.deepEqual(after.progressSignals,before.progressSignals);
});
