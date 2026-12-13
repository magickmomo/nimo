import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {isolatedWorld} from "../scripts/isolated-world.mjs";

test("HTTP-200 rejected function calls keep the private diagnostic and stop after the first attempt",t=>{
  const dir=mkdtempSync(join(tmpdir(),"nimo-snapshot-failure-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {sqlite}=isolatedWorld();
  const database=join(dir,"fixture.sqlite"), snapshot=join(dir,"fixture.sql");
  sqlite.prepare("VACUUM INTO ?").run(database);
  sqlite.close();
  const dump=spawnSync("python3",["-c",
    "import sqlite3,sys; from pathlib import Path; Path(sys.argv[2]).write_text('\\n'.join(sqlite3.connect(sys.argv[1]).iterdump()))",
    database,snapshot],{encoding:"utf8"});
  assert.ifError(dump.error);
  assert.equal(dump.status,0,dump.stderr);

  const args=JSON.stringify({operation:"set",goal:"private-sentinel-goal",reason:"Private reasoning",evidenceEventIds:[99999]});
  const mock=`
    globalThis.fetch=async (url)=>{
      if(String(url)!=="https://api.openai.com/v1/responses")throw Error("Unexpected request");
      return Response.json({status:"completed",output:[
        {type:"reasoning",content:"exclude-reasoning-sentinel"},
        {type:"function_call",name:"update_intention",arguments:${JSON.stringify(args)}}
      ],usage:{input_tokens:100,output_tokens:20}});
    };
  `;
  const output=join(dir,"results.json"), evidence=join(dir,"evidence.json");
  const runner=fileURLToPath(new URL("../scripts/snapshot-experiment.mjs",import.meta.url));
  const run=spawnSync(process.execPath,["--import",`data:text/javascript,${encodeURIComponent(mock)}`,
    runner,snapshot,output,new Date().toISOString(),evidence],{
    env:{...process.env,SNAPSHOT_STALL_SCREEN:"false",DECISIONS:"20",SNAPSHOT_TOLERATE_REJECTIONS:"false",OPENAI_API_KEY:"mock-key",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true",
      // Pin the flag set this diagnostic scenario was written against; the
      // snapshot harness otherwise defaults to the live flag set.
      COMPACT_CONTEXT:"false",ACTION_SEQUENCES:"false",INTEGRATED_ACTION_QUEUE:"false",
      REFLECTION_COMMITMENTS:"false",REFLECTION_FOLLOW_THROUGH:"false",REPETITION_SUMMARY:"false"},
    encoding:"utf8",
  });
  assert.ifError(run.error);
  assert.equal(run.status,1,run.stderr);
  const publicText=readFileSync(output,"utf8");
  const results=JSON.parse(publicText);
  assert.deepEqual(results.attempts,["model_error"]);
  assert.equal(results.finished,false);
  assert.equal(results.calls.length,1);
  assert.equal(results.calls[0].status,200);
  assert.ok(results.failedDecision.traceId>0);
  assert.deepEqual(results.decisionFailures.map(({reason,providerStatus})=>[reason,providerStatus]),
    [["intention_update_invalid_evidence",200]]);
  const privateText=readFileSync(evidence,"utf8");
  const failure=JSON.parse(privateText).find(row=>row.kind==="decision-failure");
  assert.equal(failure.ordinal,1);
  assert.equal(failure.traceId,results.failedDecision.traceId);
  assert.deepEqual(failure.response.functionCalls,[{name:"update_intention",args}]);
  assert.match(failure.diagnostic,/Intention evidence must cite verified request outcomes/);
  assert.doesNotMatch(privateText,/mock-key|exclude-reasoning-sentinel/);
  assert.doesNotMatch(publicText+run.stdout+run.stderr,/private-sentinel-goal|Intention evidence/);

  const exercise=(source,limit=2)=>spawnSync(process.execPath,["--import",`data:text/javascript,${encodeURIComponent(source)}`,
    runner,snapshot,output],{
    env:{...process.env,SNAPSHOT_STALL_SCREEN:"false",DECISIONS:String(limit),SNAPSHOT_TOLERATE_REJECTIONS:"true",
      OPENAI_API_KEY:"mock-key",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true",
      COMPACT_CONTEXT:"false",ACTION_SEQUENCES:"false",INTEGRATED_ACTION_QUEUE:"false",
      REFLECTION_COMMITMENTS:"false",REFLECTION_FOLLOW_THROUGH:"false",REPETITION_SUMMARY:"false"},
    encoding:"utf8",
  });

  // The snapshot preflight must not need to invent an allowed action, nor make
  // a network call. It only needs to build the real request in both arms.
  for (const mode of ["false","true"]) {
    const noFetch='globalThis.fetch=()=>{throw Error("Network is forbidden in preflight")};';
    const probe=spawnSync(process.execPath,["--import",`data:text/javascript,${encodeURIComponent(noFetch)}`,
      runner,snapshot,output,"--preflight"],{
      env:{...process.env,SNAPSHOT_STALL_SCREEN:"false",OPENAI_API_KEY:"",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true",
        INTEGRATED_ACTION_QUEUE:"true",REPETITION_SUMMARY:mode},
      encoding:"utf8",
    });
    assert.equal(probe.status,0,probe.stdout+probe.stderr);
    const result=JSON.parse(readFileSync(output,"utf8"));
    assert.equal(result.requestPreflight,true);
    assert.deepEqual(result.calls,[]);
    assert.deepEqual(result.decisions,[]);
  }

  const recovered=exercise(mock+`
    const reject=globalThis.fetch;
    let first=true;
    globalThis.fetch=async url=>{
      if(String(url)!=="https://api.openai.com/v1/responses")throw Error("Unexpected request");
      if(first){first=false; return reject(url);}
      return Response.json({status:"completed",output:[{
        type:"function_call",name:"think",
        arguments:JSON.stringify({purpose:"reflection",assessment:"Offline test.",nextStep:null,evidenceEventIds:[],intentDisposition:"keep"})
      }],usage:{input_tokens:100,output_tokens:20}});
    };
  `);
  assert.ifError(recovered.error);
  assert.equal(recovered.status,0,recovered.stdout+recovered.stderr);
  const resumed=JSON.parse(readFileSync(output,"utf8"));
  assert.equal(resumed.finished,true);
  assert.deepEqual(resumed.attempts,["model_error","ok"]);
  assert.equal(resumed.calls.length,2,"the rejected reply counts against the cap");
  assert.equal(resumed.decisions.length,1);
  assert.match(recovered.stdout,/Decision rejected: intention_update_invalid_evidence \(HTTP 200\)/);
  assert.doesNotMatch(recovered.stdout,/private-sentinel-goal|Intention evidence/);

  const denied=exercise(`globalThis.fetch=async()=>Response.json({error:{message:"private error text"}},{status:401});`);
  assert.equal(denied.status,1);
  assert.match(denied.stdout,/Decision rejected: provider_http_error \(HTTP 401\)/);
  assert.doesNotMatch(denied.stdout,/private error text/);
  assert.deepEqual(JSON.parse(readFileSync(output,"utf8")).attempts,["model_error"]);

  const excessive=exercise(mock,6);
  assert.equal(excessive.status,1);
  const stopped=JSON.parse(readFileSync(output,"utf8"));
  assert.equal(stopped.finished,false);
  assert.equal(stopped.calls.length,4);
  assert.equal(stopped.decisionFailures.length,4);
});
