import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
const {outputFiles}=await build({entryPoints:[new URL("../src/api-budget.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node"});
const {budgetFetch,budgetSnapshot,memoryBudgetSnapshot,quote,DAILY_LIMIT,MONTHLY_LIMIT,pacedLimit,budgetRetry}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const request={method:"POST",body:JSON.stringify({model:"gpt-6-luna",input:"hello",max_output_tokens:2200})};
const when=new Date("2026-12-03T10:00:00Z");
const url="https://api.openai.com/v1/responses";
const memoryCaps={MEMORY_DAILY_LIMIT_MICROPOUNDS:"50000",MEMORY_MONTHLY_LIMIT_MICROPOUNDS:"1500000"};
test("successful calls settle; concurrent reservations cannot exceed cap; unknown charges retained",async t=>{
 const {DB}=isolatedWorld(),env={DB,API_BUDGET_ENABLED:"true",...memoryCaps};
 let calls=0;
 t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({usage:{input_tokens:1000,output_tokens:100}})});
 await budgetFetch(env,"cognition",url,request,when);
 assert.equal((await budgetSnapshot(DB,when)).dailyMicropounds,94);
 globalThis.fetch.mock.mockImplementation(async()=>{calls++;return Response.json({error:"unknown"},{status:500})});
 const results=await Promise.allSettled(Array.from({length:500},()=>budgetFetch(env,"cognition",url,request,when)));
 const state=await budgetSnapshot(DB,when);
 assert.ok(state.dailyMicropounds<=DAILY_LIMIT);
 assert.ok(results.some(r=>r.status==="rejected"));
 assert.equal(calls,results.filter(r=>r.status==="fulfilled").length+1);
 assert.equal((await budgetSnapshot(DB,new Date("2027-01-01T00:00:00Z"))).monthlyMicropounds,0);
});
test("unknown models blocked and actual overrun halts future calls",async t=>{
 const {DB}=isolatedWorld(),env={DB,API_BUDGET_ENABLED:"true",...memoryCaps};
 assert.throws(()=>quote(JSON.stringify({model:"unknown",max_tokens:10})));
 let calls=0;
 t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({usage:{input_tokens:1000000,output_tokens:2000}})});
 await budgetFetch(env,"memory",url,request,when);
 assert.ok((await budgetSnapshot(DB,when)).stopped);
 await assert.rejects(budgetFetch(env,"cognition",url,request,when));
 assert.equal(calls,1);
});
test("daily reservations enforce a full calendar month and retain failures",async t=>{
 const {DB}=isolatedWorld(),env={DB,API_BUDGET_ENABLED:"true",...memoryCaps};
 const large={method:"POST",body:JSON.stringify({model:"gpt-4.1-mini",input:"x".repeat(60000),max_tokens:1800})};
 t.mock.method(globalThis,"fetch",async()=>{throw Error("transport unknown")});
 for(let d=1;d<=31;d++){
  const now=new Date(Date.UTC(2026,11,d,12));
  for(let i=0;i<10;i++)await assert.rejects(budgetFetch(env,"cognition",url,large,now));
  assert.ok((await budgetSnapshot(DB,now)).dailyMicropounds<=DAILY_LIMIT);
 }
 assert.ok((await budgetSnapshot(DB,new Date("2026-12-31T12:00:00Z"))).monthlyMicropounds<=MONTHLY_LIMIT);
});

test("paced allowance increases throughout waking day, including BST, and never exceeds hard cap",()=>{
 assert.equal(pacedLimit(new Date("2026-12-04T06:00:00Z")),15625);
 assert.equal(pacedLimit(new Date("2026-07-04T05:00:00Z")),15625);
 assert.equal(pacedLimit(new Date("2026-12-04T14:00:00Z")),140625);
 assert.equal(pacedLimit(new Date("2026-12-04T22:00:00Z")),DAILY_LIMIT);
});
test("budget denial distinguishes pacing, hard daily/monthly exhaustion and safety stop",()=>{
 const now=new Date("2026-12-04T10:00:00Z");
 const paced=budgetRetry(now,78000,78000,1000,null);
 assert.equal(paced.status,"paced");
 assert.ok(Date.parse(paced.retryAt)>now.getTime());
 assert.ok(pacedLimit(new Date(paced.retryAt))>=79000);
 assert.equal(budgetRetry(now,249500,249500,1000,null).retryAt,"2026-12-05T00:00:00.000Z");
 assert.equal(budgetRetry(now,1000,7999500,1000,null).retryAt,"2027-01-01T00:00:00.000Z");
 assert.equal(budgetRetry(now,0,0,1000,"overrun").status,"stopped");
});

test("memory has its own unpaced daily and monthly limits, isolated in both directions",async t=>{
 const {DB}=isolatedWorld(),env={DB,API_BUDGET_ENABLED:"true",...memoryCaps};
 const early=new Date("2026-12-05T00:02:00Z");
 const settle=async()=>Response.json({usage:{input_tokens:1000,output_tokens:100}});
 const agent=t.mock.method(globalThis,"fetch",settle);
 await assert.rejects(budgetFetch(env,"cognition",url,request,early),/paced/);
 await budgetFetch(env,"memory",url,request,early);
 assert.equal((await budgetSnapshot(DB,early)).dailyMicropounds,0);
 assert.equal((await memoryBudgetSnapshot(env,early)).dailyMicropounds,94);
 await DB.prepare("UPDATE api_budget_calls SET charged=? WHERE purpose='memory'").bind(50000).run();
 await assert.rejects(budgetFetch(env,"memory",url,request,early),err=>err.retryAt==="2026-12-06T00:00:00.000Z");
 const late=new Date("2026-12-05T16:00:00Z");
 await budgetFetch(env,"cognition",url,request,late);
 await DB.prepare("UPDATE api_budget_calls SET charged=? WHERE purpose='memory'").bind(1500000).run();
 const following=new Date("2026-12-06T16:00:00Z");
 await assert.rejects(budgetFetch(env,"memory",url,request,following),err=>err.retryAt==="2027-01-01T00:00:00.000Z");
 await budgetFetch(env,"cognition",url,request,following);
 assert.equal(agent.mock.callCount(),3);
});

test("a missing, zero or invalid memory cap blocks memory calls before the provider",async t=>{
 const {DB}=isolatedWorld(),base={DB,API_BUDGET_ENABLED:"true"};
 const provider=t.mock.method(globalThis,"fetch",async()=>{throw Error("Unexpected provider call")});
 for(const caps of [{},{...memoryCaps,MEMORY_DAILY_LIMIT_MICROPOUNDS:"0"},{...memoryCaps,MEMORY_DAILY_LIMIT_MICROPOUNDS:"5.5"},{...memoryCaps,MEMORY_MONTHLY_LIMIT_MICROPOUNDS:"40000"}]){
  await assert.rejects(budgetFetch({...base,...caps},"memory",url,request,when),/not configured/);
  assert.equal((await memoryBudgetSnapshot({...base,...caps},when)).enabled,false);
 }
 assert.equal(provider.mock.callCount(),0);
});
