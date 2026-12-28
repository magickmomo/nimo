import assert from "node:assert/strict";
import {test} from "node:test";
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {captureCases,runPairs,providerTransport} from "../scripts/cognitive-model-replay.mjs";

test("captures real matched planner and memory payloads from a private offline copy",async()=>{
 const now=new Date();now.setUTCHours(12,0,0,0);
 if(now>Date.now())now.setUTCDate(now.getUTCDate()-1);
 const capturedAt=now.toISOString(),hour=new Date(+now-3600000).toISOString();
 const dir=mkdtempSync(join(tmpdir(),"cognitive-replay-"));
 const {sqlite}=isolatedWorld();let sql;
 try{
  sqlite.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastTick',?,'$.emotions.hunger',0.1)").run(capturedAt,capturedAt);
  for(let h=0;h<4;h++)for(let i=0;i<6;i++)sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool','PICK_OK',?,?)").run("private sentinel "+i,new Date(Date.parse(hour)-h*3600000).toISOString());
  const path=join(dir,"copy.db");
  sqlite.prepare("VACUUM INTO ?").run(path);
  const dump=spawnSync("python3",["-c","import sqlite3,sys; print('\\n'.join(sqlite3.connect(sys.argv[1]).iterdump()))",path],{encoding:"utf8"});
  assert.equal(dump.status,0);sql=dump.stdout;
 }finally{sqlite.close();rmSync(dir,{recursive:true,force:true});}
 const cases=await captureCases(sql,capturedAt);
 assert.equal(cases.length,6);
 const offline=await runPairs(cases);
 assert.equal(offline.summary.mode,"offline_quotes");
 assert.equal(offline.summary.cases.length,6);
 assert.ok(!JSON.stringify(offline.summary).includes("private sentinel"));
 const sent=[];
 const fake=async(payload,kind)=>{
   sent.push(JSON.stringify({...payload,model:"matched"}));
   return kind==="planning"?{status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],selected:{type:"interest",goal:"Inspect an object",why:"Learn about the garden",successCriteria:["An inspection succeeds"],firstStep:"Travel to an object",completionProof:null}})}]}],usage:{input_tokens:300,output_tokens:50}}:
    {choices:[{finish_reason:"stop",message:{content:JSON.stringify({reviewSummary:"No enduring lessons",memories:[]})}}],usage:{prompt_tokens:300,completion_tokens:50}};
 };
 const result=await runPairs(cases,{capPence:100,send:fake,randomOrder:()=>1});
 assert.equal(result.summary.matched,6);
 for(let i=0;i<sent.length;i+=2)assert.equal(sent[i],sent[i+1]);
 assert.ok(result.summary.cases.every(r=>r.results.every(x=>x.status==="valid")),JSON.stringify(result.summary));
 assert.equal(result.blind.length,6);
 assert.ok(!JSON.stringify(result.summary).includes("private sentinel"));
 const memoryCases=await captureCases(sql,capturedAt,{plannerCount:0});
 assert.equal(memoryCases.length,4);
 assert.ok(memoryCases.every(c=>c.kind==="memory"));
 const extendedOffline=await runPairs(memoryCases,{memoryOutputLimit:4000});
 for(let i=0;i<4;i++){
   const base=offline.summary.cases[i+2],extended=extendedOffline.summary.cases[i];
   assert.equal(extended.baselineRequestHash,base.requestHash);
   assert.notEqual(extended.requestHash,base.requestHash);
   assert.equal(extended.maxOutputTokens,4000);
   assert.ok(extended.results.every((r,j)=>r.reservedMicroGBP>base.results[j].reservedMicroGBP));
 }
 const start=sent.length;
 const extended=await runPairs(memoryCases,{capPence:22,memoryOutputLimit:4000,send:fake});
 assert.equal(extended.summary.matched,4);
 assert.equal(extended.summary.memoryOutputLimit,4000);
 assert.equal(sent.length-start,8);
 assert.ok(sent.slice(start).every(s=>JSON.parse(s).max_completion_tokens===4000));
 assert.ok(extended.summary.cases.every(r=>r.results.every(x=>x.status==="valid"&&x.finishReason==="stop")));
 await assert.rejects(runPairs(memoryCases,{memoryOutputLimit:4001}),/Invalid memory screen output limit/);
 const insufficient=await runPairs(cases,{capPence:1,send:()=>assert.fail("must not call with insufficient pair reservation")});
 assert.equal(insufficient.summary.stop,"equal_cap");
 let attempts=0;
 const failed=await runPairs(cases,{capPence:100,send:async()=>{attempts++;throw Error("private error");}});
 assert.equal(attempts,1);assert.equal(failed.summary.stop,"provider_or_usage_error");
 assert.ok(!JSON.stringify(failed.summary).includes("private error"));
});

test("provider transport targets existing Cloudflare account only and disables payload logging",async()=>{
 const requests=[];
 const send=providerTransport({openaiKey:"offline-luna",cloudflareKey:"offline-ember",accountId:"a".repeat(32),fetcher:async(url,init)=>{requests.push({url,init});return Response.json({});}});
 await send({model:"meta/muse-ember-1.1"},"planning");
 await send({model:"gpt-6-luna"},"memory");
 assert.match(requests[0].url,/api.cloudflare.com.*\/ai\/v1\/responses$/);
 assert.equal(requests[0].init.headers["cf-aig-collect-log-payload"],"false");
 assert.equal(requests[0].init.headers["cf-aig-skip-cache"],"true");
 assert.equal(requests[1].url,"https://api.openai.com/v1/chat/completions");
});

test("provider errors preserve only HTTP status and numeric error codes",async()=>{
 const send=providerTransport({openaiKey:"offline-luna",cloudflareKey:"offline-ember",accountId:"a".repeat(32),fetcher:async()=>Response.json({errors:[{code:10000,message:"private provider error"}]},{status:401})});
 await assert.rejects(send({model:"meta/muse-ember-1.1"},"planning"),err=>{
  assert.equal(err.httpStatus,401);
  assert.deepEqual(err.providerCodes,[10000]);
  assert.ok(!JSON.stringify(err).includes("private provider error"));
  return true;
 });
});
