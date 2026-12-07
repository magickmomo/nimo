import test from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const at={x:3,y:13};
const modules=async()=>await importTypeScript(new URL("../src/oracle.ts",import.meta.url));
const config=DB=>({DB,ORACLE_DAILY_LIMIT_MICROPOUNDS:"100000",API_BUDGET_ENABLED:"true",OPENAI_API_KEY:"fake"});

test("three free UTC-day questions with zero coins; after that the Oracle charges and refunds ten",async()=>{
 const {DB,sqlite}=isolatedWorld(), env=config(DB);
 const {askOracle,freeOracleRemaining,oracleInvitation}=await modules();
 const balance=()=>sqlite.prepare("SELECT coins FROM vending_state WHERE id=1").get().coins;
 const finish=(id,status="answered")=>sqlite.prepare("UPDATE oracle_queries SET status=? WHERE id=?").run(status,id);
 sqlite.exec("UPDATE vending_state SET coins=0");
 assert.match(oracleInvitation(true,null,true),/three questions each day cost no coins.*10 garden coins/);
 await assert.rejects(askOracle(DB,{x:4,y:4},"Too far?",false,env),/within two steps/);
 for(let i=0;i<3;i++){
   const row=await askOracle(DB,at,"How does a garden work?",false,env);
   assert.equal(row.cost,0);
   await assert.rejects(askOracle(DB,at,"Concurrent question?",false,env),/already researching/);
   finish(row.id);
 }
 assert.equal(balance(),0);
 assert.equal(await freeOracleRemaining(DB),0);
 await assert.rejects(askOracle(DB,at,"Too expensive?",false,env),/costs 10 coins/);
 sqlite.exec("UPDATE vending_state SET coins=20");
 const fourth=await askOracle(DB,at,"Fourth?",false,env);
 assert.equal(fourth.cost,10);
 assert.equal(balance(),10);
 finish(fourth.id,"failed");
 finish(fourth.id,"failed");
 assert.equal(balance(),20);
 assert.equal(await freeOracleRemaining(DB),0);
 const next=await askOracle(DB,at,"Another paid question?",false,env);
 assert.equal(next.cost,10);
 finish(next.id);
 sqlite.exec("UPDATE oracle_queries SET asked_at='2000-01-01T00:00:00.000Z'");
 assert.equal(await freeOracleRemaining(DB),3);
 assert.equal((await askOracle(DB,at,"New day?",false,env)).cost,0);
});

test("research starts once per reservation, ignores action pacing, and stops at the separate daily cap",async t=>{
 const {DB,sqlite}=isolatedWorld(), env=config(DB);
 const {askOracle}=await modules();
 const {researchOracleQuestion}=await loadWorldWorker();
 const posts=[];
 sqlite.exec("UPDATE vending_state SET coins=50");
 sqlite.prepare(`INSERT INTO api_budget_calls(id,day,month,purpose,model,reserved,charged,status)
  VALUES ('actions-spent',date('now'),strftime('%Y-%m','now'),'cognition','gpt-6-luna',250000,250000,'reserved')`).run();
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   if(init.method==="POST"){
     posts.push(JSON.parse(init.body));
     return Response.json({id:"resp_mock_"+posts.length});
   }
   return Response.json({status:"completed",output:[{content:[{type:"output_text",text:"Water a dry planted plot."}]}],
     usage:{input_tokens:800,output_tokens:80}});
 });
 for(let i=0;i<6;i++){
   await askOracle(DB,at,"How do I water a plot?",false,env);
   await Promise.all([researchOracleQuestion(env),researchOracleQuestion(env)]);
   await researchOracleQuestion(env);
 }
 assert.equal(posts.length,6);
 assert.equal(posts[0].max_tool_calls,1);
 assert.match(posts[0].input[0].content,/Authoritative reference/);
 assert.match(posts[0].input[0].content,/growthSecondsAfterWatering/);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM oracle_queries WHERE status='unsourced'").get().n,6);
 assert.equal(sqlite.prepare("SELECT sum(charged) total FROM api_budget_calls").get().total,250000);
 await assert.rejects(askOracle(DB,at,"Over the cap?",false,env),/allowance/);
 sqlite.exec("UPDATE oracle_queries SET budget_day='2000-01-01'");
 assert.equal((await askOracle(DB,at,"After the budget reset?",false,env)).cost,10);
});

test("no cap set means no submission, and ambiguous submission failures retain the reserve",async t=>{
 const {DB,sqlite}=isolatedWorld(), env=config(DB);
 const {askOracle}=await modules();
 const {researchOracleQuestion}=await loadWorldWorker();
 let calls=0;
 t.mock.method(globalThis,"fetch",async()=>{calls++;throw Error("Connection lost");});
 const row=await askOracle(DB,at,"Test?",false,env);
 assert.equal((await researchOracleQuestion({...env,ORACLE_DAILY_LIMIT_MICROPOUNDS:undefined})).status,"budget_wait");
 assert.equal(calls,0);
 assert.equal((await researchOracleQuestion(env)).status,"failed");
 assert.equal((await researchOracleQuestion(env)).status,"idle");
 assert.equal(calls,1);
 assert.equal(sqlite.prepare("SELECT budget_reserved FROM oracle_queries WHERE id=?").get(row.id).budget_reserved,30000);
});

test("the turn can offer a free question with no coins and the executed request uses current pricing",async t=>{
 const {DB,sqlite}=isolatedWorld();
 const {tick}=await loadWorldWorker();
 const env={...config(DB),OPENAI_MODEL:"gpt-6-luna",COMPACT_CONTEXT:"true"};
 // Use the current UTC date at noon so the normal action pacing can fund this test turn.
 const now=new Date();
 now.setUTCHours(12,0,0,0);
 t.mock.timers.enable({apis:["Date"],now});
 sqlite.exec("UPDATE world_position SET x=3,y=13; UPDATE vending_state SET coins=0");
 let request;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   request=JSON.parse(init.body);
   return Response.json({usage:{input_tokens:2000,output_tokens:100},output:[{
     type:"function_call",name:"ask_oracle",arguments:JSON.stringify({question:"How do I harvest a plot?"})
   }]});
 });
 assert.equal((await tick(env,true)).status,"ok");
 assert.ok(request.tools.some(tool=>tool.name==="ask_oracle"));
 assert.match(request.input,/first three questions per day free/);
 assert.match(request.input,/Further questions cost 10 garden coins/);
 assert.equal(sqlite.prepare("SELECT coin_price,status FROM oracle_queries").get().coin_price,0);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='ORACLE_WHISPER'").get().n,1);
});
