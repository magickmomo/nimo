import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
const {outputFiles}=await build({entryPoints:[new URL("../src/affect/live.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node"});
const {runLiveAffect,affectHistory,AFFECT_LIMIT}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const now=new Date("2026-12-11T10:00:00Z");
const dims=["novelty","agency","surprise","friction","progress","achievement"];
function setup(){const {DB,sqlite}=isolatedWorld();return {DB,sqlite,env:{DB,OPENAI_API_KEY:"test",AFFECT_SHADOW_ENABLED:"true"}}}
function add(sqlite,action="RESTED",content="Sat quietly",at="2026-12-11T09:55:00.000Z"){return Number(sqlite.prepare("INSERT INTO events(kind,content,action,created_at) VALUES('tool',?,?,?) RETURNING id").get(content,action,at).id)}
function reply(init,overrides={},progressBasis=null){
 const id=JSON.parse(JSON.parse(init.body).messages[1].content).current.id;
 const scores={...Object.fromEntries(dims.map(d=>[d,d==="surprise"?null:.5])),...overrides};
 const appraisal={scores,progressBasis,
   evidence:Object.fromEntries(dims.map(d=>[d,scores[d]===null?[]:[id]])),
   explanation:Object.fromEntries(dims.map(d=>[d,"Observed outcome"]))};
 return Response.json({usage:{prompt_tokens:1000,completion_tokens:100},
   choices:[{finish_reason:"stop",message:{content:JSON.stringify(appraisal)}}]});
}

function withEffect(sqlite,{action,subjectId,metric,before,after,aim,censored=false}){
 const id=add(sqlite,action,"Completed the action.");
 sqlite.prepare("INSERT INTO episodic_memory(event_id,decision_key,subject,context_json,outcome_json) VALUES(?,?,?,?,?)")
  .run(id,"decision:"+id,subjectId,JSON.stringify({intention:aim}),
    JSON.stringify({needEffects:[{subjectId,metric,before,after,censored}]}));
 return id;
}

test("disabled mode is inert; concurrent cron calls charge once and persist independent state",async t=>{
 const {DB,sqlite,env}=setup();add(sqlite);const original=sqlite.prepare("SELECT state FROM world WHERE id=1").get().state;
 const mock=t.mock.method(globalThis,"fetch",async(_,init)=>reply(init));
 await runLiveAffect({...env,AFFECT_SHADOW_ENABLED:"false"},now);
 assert.equal(mock.mock.callCount(),0);
 await Promise.all([runLiveAffect(env,now),runLiveAffect(env,now)]);
 const h=await affectHistory(env,now);
 assert.equal(mock.mock.callCount(),1);assert.equal(h.rows.length,1);assert.equal(h.rows[0].status,"applied");assert.equal(h.charged,188);
 assert.equal(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state,original);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM api_budget_calls").get().n,0);
 await runLiveAffect(env,now);assert.equal(mock.mock.callCount(),1);
});
test("separate budget blocks before provider; failures retain reservations without retry",async t=>{
 const {sqlite,env}=setup();const first=add(sqlite);const mock=t.mock.method(globalThis,"fetch",async()=>{throw Error("transport unknown")});
 await runLiveAffect(env,now);
 const h=await affectHistory(env,now);assert.equal(h.rows[0].status,"error");assert.ok(h.charged>0);
 await runLiveAffect(env,now);assert.equal(mock.mock.callCount(),1);
 sqlite.prepare("UPDATE affect_shadow_live SET charged=? WHERE event_id=?").run(AFFECT_LIMIT,first);
 add(sqlite,"RESTED","Rested again","2026-12-11T09:56:00.000Z");
 await runLiveAffect(env,now);assert.equal(mock.mock.callCount(),1);
});
test("crash after reservation recovers cursor without duplicate billing",async t=>{
 const {sqlite,env}=setup();const id=add(sqlite);
 sqlite.prepare("INSERT INTO affect_shadow_live(event_id,observed_at,action,status,claimed_at,day,charged,model) VALUES(?,?,?,'claimed',?,?,?,?)").run(id,now.getTime()-300000,"RESTED",now.getTime()-300000,"2026-12-11",1000,"gpt-6-luna");
 const mock=t.mock.method(globalThis,"fetch",async(_,init)=>reply(init));
 await runLiveAffect(env,now);assert.equal(mock.mock.callCount(),0);
 const h=await affectHistory(env,now);assert.equal(h.cursor.event_id,id);assert.equal(h.rows[0].status,"error");assert.equal(h.charged,1000);
 add(sqlite,"RESTED","Rested again","2026-12-11T09:56:00.000Z");await runLiveAffect(env,now);assert.equal(mock.mock.callCount(),1);
});
test("provider overrun stops only the shadow ledger",async t=>{
 const {sqlite,env}=setup();add(sqlite);
 const mock=t.mock.method(globalThis,"fetch",async(_,init)=>{const data=await reply(init).json();data.usage.prompt_tokens=1000000;return Response.json(data)});
 await runLiveAffect(env,now);assert.equal((await affectHistory(env,now)).cursor.stopped,1);
 add(sqlite,"RESTED","Again","2026-12-11T09:56:00.000Z");await runLiveAffect(env,now);assert.equal(mock.mock.callCount(),1);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM api_budget_stop").get().n,0);
});

test("observed fullness loss overrides false model credit without lowering agency",async t=>{
 const {sqlite,env}=setup();
 const id=withEffect(sqlite,{action:"EAT_OK",subjectId:"fruit:red",metric:"fullness",before:20.33,after:2.33,aim:"Improve fullness"});
 const mock=t.mock.method(globalThis,"fetch",async(_,init)=>{
  const {current}=JSON.parse(JSON.parse(init.body).messages[1].content);
  assert.deepEqual(current.needEffects,[{subjectId:"fruit:red",metric:"fullness",before:20.33,after:2.33,censored:false}]);
  assert.equal(current.intention,"Improve fullness");
  return reply(init,{agency:1,progress:1,achievement:1,friction:0},{metric:"fullness",direction:"increase"});
 });
 await runLiveAffect(env,now);
 const {appraisal,state}= (await affectHistory(env,now)).rows[0];
 assert.equal(appraisal.scores.progress,-.18);
 assert.equal(appraisal.scores.achievement,0);
 assert.equal(appraisal.scores.agency,1);
 assert.deepEqual(appraisal.evidence.progress,[String(id)]);
 assert.ok(state.affect.pleasure<state.baseline.pleasure);
 assert.equal(mock.mock.callCount(),1);
});

test("signed progress follows the aim for any measured effect, including increases, decreases and no change",async t=>{
 const cases=[
  {before:20,after:55,direction:"increase",expected:.35},
  {before:80,after:60,direction:"decrease",expected:.2},
  {before:80,after:60,direction:"increase",expected:-.2},
  {before:100,after:100,direction:"increase",expected:0,censored:true},
 ];
 for(const {before,after,direction,expected,censored} of cases){
  await t.test(`${before}->${after} when aiming to ${direction}`,async sub=>{
   const {sqlite,env}=setup();
   withEffect(sqlite,{action:"NEW_ACTIVITY",subjectId:"activity:new",metric:"new_meter",before,after,aim:direction+" new meter",censored});
   sub.mock.method(globalThis,"fetch",async(_,init)=>reply(init,{progress:1,achievement:1},{metric:"new_meter",direction}));
   await runLiveAffect(env,now);
   const {appraisal}= (await affectHistory(env,now)).rows[0];
   assert.equal(appraisal.scores.progress,expected);
   assert.equal(appraisal.scores.achievement,expected>0?1:0);
  });
 }
});

test("missing measured effects cannot substantiate a claimed progress basis",async t=>{
 const {sqlite,env}=setup();
 add(sqlite,"SKETCH_REVIEWED","Reviewed a sketch drawn earlier");
 t.mock.method(globalThis,"fetch",async(_,init)=>reply(init,{progress:1},{metric:"fullness",direction:"increase"}));
 await runLiveAffect(env,now);
 const {appraisal}= (await affectHistory(env,now)).rows[0];
 assert.equal(appraisal.scores.progress,null);
 assert.deepEqual(appraisal.evidence.progress,[]);
 assert.ok(appraisal.rejections.progress);
});
