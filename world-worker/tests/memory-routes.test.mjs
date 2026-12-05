import assert from "node:assert/strict";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";

test("Worker memory routes retain their authorization, data and review boundaries",async()=>{
  const {outputFiles}=await build({
    entryPoints:[fileURLToPath(new URL("../src/index.ts",import.meta.url))],
    bundle:true,write:false,format:"esm",platform:"node"
  });
  const {default:worker}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
  const calls=[];
  const secret="local-memory-route-test";
  const memory={id:7,subject:"place:garden",statement:"I tended the garden.",category:"place"};
  const evidence={id:9,action:"WATER_PLOT_OK"};
  const evaluation={id:11,subject:"plot_001",action:"inspection"};
  const db={prepare(sql){return {bind(...args){return {async all(){
    calls.push(args);
    if(sql.includes("FROM consolidated_memories_v2 m"))return {results:[memory]};
    if(sql.includes("FROM memory_evidence_v2 me JOIN events e ON e.id=me.event_id"))return {results:[evidence]};
    if(sql.includes("FROM experience_evaluations"))return {results:[evaluation]};
    assert.fail("Unexpected database query");
  }};}};}};
  const env={WORLD_INTERNAL_SECRET:secret,DB:db};
  const send=(path,{authorized=true,...init}={})=>worker.fetch(new Request("https://worker.test"+path,{
    headers:authorized?{Authorization:"Bearer "+secret}:{},...init
  }),env,{});
  const closed=await send("/memories",{authorized:false});
  assert.equal(closed.status,401);
  assert.equal(closed.headers.get("Cache-Control"),"no-store");
  assert.deepEqual(calls,[]);

  const memories=await send("/memories");
  assert.equal(memories.status,200);
  assert.equal(memories.headers.get("Cache-Control"),"no-store");
  assert.deepEqual(await memories.json(),{memories:[{...memory,evidence:[evidence]}],limit:24});
  const experience=await send("/experience");
  assert.deepEqual(await experience.json(),{evaluations:[evaluation],mode:"observation_only"});
  assert.deepEqual(calls,[[24],[7],[60]]);

  const malformed=await send("/memories/consolidation/preview",{method:"POST",body:JSON.stringify({start:42})});
  assert.equal(malformed.status,400);
  assert.deepEqual(await malformed.json(),{error:"Expected UTC hour start"});
  const invalidHour=await send("/memories/consolidation/preview",{method:"POST",body:JSON.stringify({start:"not an hour"})});
  assert.equal(invalidHour.status,400);
  assert.match((await invalidHour.json()).error,/completed UTC hour/);
  assert.deepEqual(calls,[[24],[7],[60]]);
});
