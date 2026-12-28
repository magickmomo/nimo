import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
const {outputFiles}=await build({entryPoints:[new URL("../src/api-budget.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node"});
const {budgetFetch,budgetSnapshot,memoryBudgetSnapshot,quote,emberCharge,DAILY_LIMIT,MONTHLY_LIMIT,pacedLimit,budgetRetry}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const request={method:"POST",body:JSON.stringify({model:"gpt-6-luna",input:"hello",max_output_tokens:2200})};
const when=new Date("2026-12-03T10:00:00Z");
const url="https://api.openai.com/v1/responses";
const memoryCaps={MEMORY_DAILY_LIMIT_MICROPOUNDS:"50000",MEMORY_MONTHLY_LIMIT_MICROPOUNDS:"1500000"};
test("successful calls settle; concurrent reservations cannot exceed cap; unknown charges retained",async t=>{
 const {DB}=isolatedWorld(),env={DB,API_BUDGET_ENABLED:"true",...memoryCaps};
 let calls=0;
 t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({usage:{input_tokens:1000,output_tokens:100}})});
 await budgetFetch(env,"cognition",url,request,when);
 assert.equal((await budgetSnapshot(DB,when)).dailyMicropounds,188);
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
 assert.equal(pacedLimit(new Date("2026-12-04T14:00:00Z")),132812);
 assert.equal(pacedLimit(new Date("2026-12-04T21:00:00Z")),235351);
 assert.equal(pacedLimit(new Date("2026-07-04T20:00:00Z")),235351);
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
 assert.equal((await memoryBudgetSnapshot(env,early)).dailyMicropounds,188);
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

test("rollups backfill outstanding charges and preserve totals on settlement, deletion and reapplication",async()=>{
 const {sqlite,DB}=isolatedWorld();
 const {readFileSync}=await import("node:fs");
 const migration=readFileSync(new URL("../migrations/038_read_efficiency.sql",import.meta.url),"utf8");
 sqlite.exec("DROP TRIGGER api_budget_accumulate; DROP TRIGGER api_budget_reconcile; DROP TRIGGER api_budget_subtract; DROP TRIGGER api_budget_immutable_period; DROP TABLE api_budget_totals;");
 sqlite.exec(`INSERT INTO api_budget_calls VALUES
 ('a','2026-12-03','2026-12','memory','gpt-4.1-mini',600,600,'reserved',NULL,NULL),
 ('b','2026-12-02','2026-12','memory','gpt-4.1-mini',600,200,'settled',NULL,NULL),
 ('c','2026-12-03','2026-12','cognition','gpt-6-luna',600,80,'settled',NULL,NULL)`);
 sqlite.exec(migration);
 const env={DB,API_BUDGET_ENABLED:"true",...memoryCaps};
 assert.equal((await memoryBudgetSnapshot(env,when)).monthlyMicropounds,800);
 assert.equal((await budgetSnapshot(DB,when)).monthlyMicropounds,80);
 sqlite.exec("UPDATE api_budget_calls SET charged=300 WHERE id='a'");
 assert.equal((await memoryBudgetSnapshot(env,when)).dailyMicropounds,300);
 assert.equal((await memoryBudgetSnapshot(env,when)).monthlyMicropounds,500);
 sqlite.exec("DELETE FROM api_budget_calls WHERE id='b'");
 sqlite.exec(migration);
 assert.equal((await memoryBudgetSnapshot(env,when)).monthlyMicropounds,300);
 assert.throws(()=>sqlite.exec("UPDATE api_budget_calls SET purpose='cognition' WHERE id='a'"),/cannot change/);
});

test("new Worker can claim safely before migration 038 exists",async t=>{
 const {sqlite,DB}=isolatedWorld();
 sqlite.exec("DROP TRIGGER api_budget_accumulate; DROP TRIGGER api_budget_reconcile; DROP TRIGGER api_budget_subtract; DROP TRIGGER api_budget_immutable_period; DROP TABLE api_budget_totals;");
 const env={DB,API_BUDGET_ENABLED:"true"};
 const provider=t.mock.method(globalThis,"fetch",async()=>Response.json({usage:{input_tokens:1000,output_tokens:100}}));
 await budgetFetch(env,"cognition",url,request,when);
 assert.equal(provider.mock.callCount(),1);
 assert.equal((await budgetSnapshot(DB,when)).dailyMicropounds,188);
});


test("Luna memory requests reserve against standard rates and completion cap",()=>{
 const body=JSON.stringify({model:"gpt-6-luna",reasoning_effort:"none",max_completion_tokens:1800,messages:[{role:"user",content:"Review"}]});
 const q=quote(body);
 assert.deepEqual(q.price,[0.10,0.50]);
 assert.equal(q.reserve,Math.ceil(((new TextEncoder().encode(body).length+4096)*0.10+1800*0.50)*1.25));
 assert.throws(()=>quote(JSON.stringify({model:"gpt-6-luna",max_completion_tokens:2201})));
});

test("Luna settles verified cache reads and retains full pricing for invalid counts",async t=>{
 const {DB,sqlite}=isolatedWorld();
 t.after(()=>sqlite.close());
 const env={DB,API_BUDGET_ENABLED:"true"};
 let usage;
 t.mock.method(globalThis,"fetch",async()=>Response.json({usage}));
 for(const cached of [800,1001,-1,1.5]){
  usage={input_tokens:1000,output_tokens:100,input_tokens_details:{cached_tokens:cached}};
  await budgetFetch(env,"cognition",url,request,when);
 }
 usage={prompt_tokens:1000,completion_tokens:100,prompt_tokens_details:{cached_tokens:800}};
 await budgetFetch(env,"cognition",url,request,when);
 usage={input_tokens:1000,output_tokens:100,input_tokens_details:{
  cached_tokens:400,cache_write_tokens:500,cache_write_tokens_details:{ttl_30m_tokens:300,ttl_12h_tokens:200},
 }};
 await budgetFetch(env,"cognition",url,request,when);
 const rows=sqlite.prepare("SELECT charged,reserved FROM api_budget_calls ORDER BY rowid").all();
 assert.deepEqual(rows.map(row=>row.charged),[98,188,188,188,98,190]);
 assert.ok(rows.every(row=>row.reserved===quote(request.body,"cognition").reserve));
 assert.equal((await budgetSnapshot(DB,when)).dailyMicropounds,950);
});

test("pilot releases the cognition allowance in 480 UK slots",()=>{
  for(const start of ["2026-12-14T06:00:00Z","2026-07-14T05:00:00Z"]){
    const at=minute=>new Date(Date.parse(start)+minute*60000);
    assert.equal(pacedLimit(at(-1),true),0);
    assert.equal(pacedLimit(at(0),true),8000);
    for(let i=0;i<960;i+=2){
      assert.equal(pacedLimit(at(i),true),pacedLimit(at(i+1),true));
      assert.ok(pacedLimit(at(i),true)>pacedLimit(at(i-1),true));
    }
    assert.equal(pacedLimit(at(958),true),DAILY_LIMIT);
    assert.equal(budgetRetry(at(0),3000,3000,5200,null,true).retryAt,at(2).toISOString());
    assert.equal(budgetRetry(at(956),249000,249000,5200,null,true).status,"exhausted");
    assert.equal(budgetRetry(at(0),0,MONTHLY_LIMIT,5200,null,true).status,"exhausted");
  }
});

test("hourly exception admits only the Luna planner within existing cognition limits",async t=>{
 const body=JSON.stringify({model:"gpt-6-luna",max_output_tokens:6000,text:{format:{name:"hourly_pursuit"}}});
 assert.throws(()=>quote(body,"cognition"),/Unsupported/);
 assert.throws(()=>quote(body,"memory",true),/Unsupported/);
 assert.ok(quote(body,"cognition",true).reserve>0);
 assert.throws(()=>quote(body.replace("6000","6001"),"cognition",true),/Unsupported/);
 assert.throws(()=>quote(body.replace("hourly_pursuit","ordinary"),"cognition",true),/Unsupported/);
 const {DB}=isolatedWorld();let calls=0;
 t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({usage:{input_tokens:5000,output_tokens:2000}});});
 await assert.rejects(budgetFetch({DB},"cognition",url,{method:"POST",body},when,true),/requires cognition budget/);
 await budgetFetch({DB,API_BUDGET_ENABLED:"true"},"cognition",url,{method:"POST",body},when,true);
 assert.equal(calls,1);assert.ok((await budgetSnapshot(DB,when)).dailyMicropounds>0);
});

test("Terra uses the independent memory ledger and verified cache rates; never the actor budget",async t=>{
 const {sqlite,DB}=isolatedWorld();
 t.after(()=>sqlite.close());
 const env={DB,API_BUDGET_ENABLED:"true",...memoryCaps};
 const terra={method:"POST",body:JSON.stringify({model:"gpt-6.1-terra",reasoning_effort:"low",max_completion_tokens:1800,messages:[{role:"user",content:"Review"}]})};
 const q=quote(terra.body,"memory");
 assert.deepEqual(q.price,[1,5]);
 assert.equal(q.reserve,Math.ceil(((new TextEncoder().encode(terra.body).length+4096)*1.25+1800*5)*1.25));
 assert.throws(()=>quote(terra.body,"cognition"),/Unsupported/);
 const fetcher=t.mock.method(globalThis,"fetch",async()=>Response.json({usage:{
  prompt_tokens:1000,completion_tokens:100,prompt_tokens_details:{
   cached_tokens:400,cache_write_tokens:400,cache_write_tokens_details:{ttl_30m_tokens:400,ttl_12h_tokens:0}
  }
 }}));
 await budgetFetch(env,"memory",url,terra,when);
 const ledger=sqlite.prepare("SELECT model,purpose,charged,status FROM api_budget_calls").get();
 assert.deepEqual({...ledger},{model:"gpt-6.1-terra",purpose:"memory",charged:1525,status:"settled"});
 await assert.rejects(budgetFetch(env,"cognition",url,terra,when),/Unsupported/);
 await DB.prepare("UPDATE api_budget_calls SET charged=? WHERE purpose='memory'").bind(50000).run();
 await assert.rejects(budgetFetch(env,"memory",url,terra,when),/allowance exhausted/);
 assert.equal(fetcher.mock.callCount(),1);
 assert.equal((await budgetSnapshot(DB,when)).dailyMicropounds,0);
});

test("Ember cannot use actor budget, bypass caps, or call the provider without an AI binding",async t=>{
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 const body=JSON.stringify({model:"meta/muse-ember-1.1",max_completion_tokens:1800,response_format:{type:"json_schema"}});
 const request={method:"POST",body};
 assert.throws(()=>quote(body,"cognition"),/Unsupported/);
 const plan=JSON.stringify({model:"meta/muse-ember-1.1",max_output_tokens:6000,text:{format:{name:"hourly_pursuit"}}});
 assert.throws(()=>quote(plan,"cognition"),/Unsupported/);
 assert.ok(quote(plan,"cognition",true).reserve>0);
 assert.deepEqual(quote(body,"memory").price,[0.07,0.35]);
 let calls=0;const AI={run:async()=>{calls++;throw Error("unexpected");}};
 await assert.rejects(budgetFetch({DB,AI},"memory",url,request,when),/requires the API budget/);
 await assert.rejects(budgetFetch({DB,API_BUDGET_ENABLED:"true",...memoryCaps},"memory",url,request,when),/AI binding/);
 await assert.rejects(budgetFetch({DB,AI,API_BUDGET_ENABLED:"true",MEMORY_DAILY_LIMIT_MICROPOUNDS:"1",MEMORY_MONTHLY_LIMIT_MICROPOUNDS:"1"},"memory",url,request,when),/cap/);
 assert.equal(calls,0);
});

test("Ember memory review alone can reserve the validated 4000-token limit",async()=>{
 const payload={model:"meta/muse-ember-1.1",max_completion_tokens:4000,response_format:{type:"json_schema",json_schema:{name:"nimo_personal_memory_review"}}};
 const body=JSON.stringify(payload);
 assert.equal(quote(body,"memory").reserve,emberCharge(new TextEncoder().encode(body).length+4096,4000));
 for(const altered of [
   {...payload,max_completion_tokens:4001},
   {...payload,response_format:{type:"json_schema",json_schema:{name:"other"}}},
   {...payload,model:"gpt-6-luna"},
   {...payload,tools:[{type:"function"}]},
 ])assert.throws(()=>quote(JSON.stringify(altered),"memory"),/Unsupported/);
 assert.throws(()=>quote(body,"cognition"),/Unsupported/);
});
