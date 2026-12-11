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
function reply(init){const id=JSON.parse(JSON.parse(init.body).messages[1].content).current.id;const scores=Object.fromEntries(dims.map(d=>[d,d==="surprise"?null:.5]));return Response.json({usage:{prompt_tokens:1000,completion_tokens:100},choices:[{finish_reason:"stop",message:{content:JSON.stringify({scores,evidence:Object.fromEntries(dims.map(d=>[d,d==="surprise"?[]:[id]])),explanation:Object.fromEntries(dims.map(d=>[d,"Observed outcome"]))})}}]})}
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
