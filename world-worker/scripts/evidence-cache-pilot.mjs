import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
import {createRequire} from "node:module";
import {setTimeout as delay} from "node:timers/promises";
import {isolatedWorld,loadWorldWorker} from "./isolated-world.mjs";

const paid=process.argv.includes("--paid");
const tokenPath=process.env.PILOT_TOKENIZER_PATH??"/tmp/nimo-pilot-tokenizer/node_modules/js-tiktoken";
const tokenizer=createRequire(import.meta.url)(tokenPath).getEncoding("o200k_base");
const key=process.env.OPENAI_API_KEY;
if(paid&&(!key||!/^\d+$/.test(process.env.PILOT_ID??"")))throw Error("Missing pilot credentials or run ID");
const {tick}=await loadWorldWorker();
const http=globalThis.fetch;
const out=console.log.bind(console);
// Tick diagnostic logs include full synthetic tool details; only emit aggregate results.
console.log=()=>{};
const cadence=180_000, maxCalls=20, reservePerCall=.0025;
const started=Date.now(), records=[];
let sends=0;
const fixtures=[...Array(10)].map((_,i)=>({i,id:900+i,scene:i<5?"meal":"art",minute:i*3}));

function snapshot(f){
  const {DB,sqlite}=isolatedWorld();
  const goal=f.scene==="meal"?"Restore fullness with amber fruit":"Finish a canopy sketch";
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?) WHERE id=1").run(goal);
  sqlite.exec("UPDATE world_position SET x=4,y=6; UPDATE events SET created_at='2026-12-12T12:00:00Z'");
  if(f.scene==="art")sqlite.exec(`INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','pilot');
    INSERT INTO nimo_sketches(id,title,intention,status,stroke_count,strokes_json)
    VALUES(1,'Canopy study','Compare the outline to the path','drawing',1,
    '[{"points":[[10,55],[55,30]],"color":"#998a69","width":3}]');`);
  else sqlite.exec("UPDATE world_food_trees SET seen_fruit='amber',last_seen_stock=3,last_inspected_at='2026-12-12T12:00:00Z' WHERE id='tree_004'");
  sqlite.prepare("INSERT INTO events(id,kind,action,content,created_at) VALUES(?,'tool',?,?,?)").run(f.id,
    f.scene==="meal"?"EAT_OK":"SKETCH_DRAWN",f.scene==="meal"?"Ate amber fruit. Fullness 45% to 80%.":"Added 1 pencil stroke to sketch #1; total 1.",
    new Date(Date.parse("2026-12-12T12:00:00Z")+f.minute*60_000).toISOString());
  return {DB,sqlite};
}

function usageCost(usage){
  const i=usage?.input_tokens,o=usage?.output_tokens,d=usage?.input_tokens_details;
  if(!Number.isSafeInteger(i)||!Number.isSafeInteger(o))return null;
  const c=Number.isSafeInteger(d?.cached_tokens)?d.cached_tokens:null;
  const w=Number.isSafeInteger(d?.cache_write_tokens)?d.cache_write_tokens:null;
  const long=d?.cache_write_tokens_details?.ttl_12h_tokens??0;
  const cost=(cache,write,longWrite)=>
    ((i-cache-write)*.10+cache*.01+(write-longWrite)*.125+longWrite*.25+o*.50)/1e6;
  const exact=c!==null&&w!==null&&c+w<=i&&long<=w;
  return {i,o,c,w,long,usd:exact?cost(c,w,long):null,
    lowUsd:exact?cost(c,w,long):cost(c??i,w??0,long),
    highUsd:exact?cost(c,w,long):cost(c??0,w??i-(c??0),long)};
}

const one=async (fixture,arm,verifyOnly)=>{
  const {DB,sqlite}=snapshot(fixture);
  let sent,body,stats,provider,attempts=0,elapsedMs;
  globalThis.fetch=async (url,init)=>{
    assert.equal(++attempts,1,"one request per frozen snapshot");
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    sent=JSON.parse(init.body);
    assert.equal(sent.model,"gpt-6-luna");
    assert.equal(sent.max_output_tokens,2200);
    assert.deepEqual(sent.tools.map(t=>t.name),["decide_turn"]);
    assert.ok(tokenizer.encode(sent.input).length+tokenizer.encode(JSON.stringify(sent.tools)).length<=6000);
    if(verifyOnly)return Response.json({output:[{type:"function_call",name:"decide_turn",
      arguments:JSON.stringify({now:{action:"remember",text:"Noted.",intentDisposition:"keep"},next:[]})}]});
    assert.ok(sends<maxCalls&&(sends+1)*reservePerCall<=.05);
    sends++;
    const stamp=Date.now();
    // Namespace for accounting; the arms also differ in schema by design.
    let response;
    try{
      response=await http(url,{...init,body:JSON.stringify({...sent,prompt_cache_key:"nimo-evidence-pilot-"+process.env.PILOT_ID+"-"+arm}),signal:AbortSignal.timeout(60000)});
      body=await response.clone().json().catch(()=>null);
      stats=usageCost(body?.usage);
      provider={status:response.status,returnedUsage:!!stats};
      return response;
    }catch(error){provider={status:null,returnedUsage:false};throw error;}
    finally{elapsedMs=Date.now()-stamp;}
  };
  try{
    const result=await tick({DB,OPENAI_API_KEY:verifyOnly?"stub":key,OPENAI_MODEL:"gpt-6-luna",ACTION_SEQUENCES:"true",
      INTEGRATED_ACTION_QUEUE:"true",COMPACT_CONTEXT:"true",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true",
      REFLECTION_COMMITMENTS:"true",REFLECTION_FOLLOW_THROUGH:"true",EVIDENCE_IDS_IN_CONTEXT:arm==="candidate"?"true":undefined},true);
    const trace=sqlite.prepare("SELECT detail,result,metadata FROM action_trace WHERE kind='decide' ORDER BY id DESC LIMIT 1").get();
    const meta=JSON.parse(trace?.metadata??"{}");
    let picked=null;
    try{
      const args=JSON.parse(body?.output?.find(j=>j.type==="function_call")?.arguments??"null");
      const now=args?.now??{};
      const target=now.objectId??now.treeId??now.fruit??now.plotId??now.itemId??now.item??now.sketchId??now.direction??null;
      const safe=s=>typeof s==="string"&&/^[a-z0-9_]{1,60}$/i.test(s)?s:typeof s==="number"&&Number.isSafeInteger(s)?s:null;
      picked={action:safe(now.action),target:safe(target),tail:Array.isArray(args?.next)?args.next.map(s=>[safe(s.action),safe(s.target)]):[]};
    }catch{}
    if(verifyOnly)assert.equal(result.status,"ok");
    else {
      records.push({i:fixture.i,scene:fixture.scene,arm,provider,elapsedMs,stats,status:result.status,
        reason:meta.reasonCode??null,picked,plan:meta.sequenceLength??null,
        executionFailed:typeof result.toolOutcome==="string"&&/\b(?:FAILED|ERROR)\b/.test(result.toolOutcome)});
      writeFileSync("evidence-cache-summary.json",JSON.stringify({records},null,2));
      out("CACHE_PILOT_STEP",JSON.stringify(records.at(-1)));
    }
    return sent;
  }finally{globalThis.fetch=http;sqlite.close();}
};

if(!paid){
  for(const scene of ["meal","art"]){
    const group=fixtures.filter(f=>f.scene===scene).slice(0,2);
    for(const arm of ["baseline","candidate"]){
      const payloads=[];
      for(const f of group)payloads.push(await one(f,arm,true));
      assert.equal(JSON.stringify(payloads[0].tools)===JSON.stringify(payloads[1].tools),arm==="candidate");
    }
  }
  out("CACHE_PILOT_PREFLIGHT_OK");
}else{
  for(const f of fixtures){
    if(f.i>0)await delay(Math.max(0,started+f.i*cadence-Date.now()));
    // Counterbalance which arm goes first, without concurrent cache activity.
    for(const arm of f.i%2?["candidate","baseline"]:["baseline","candidate"])await one(f,arm,false);
  }
  const sums={};
  for(const arm of ["baseline","candidate"]){
    const rows=records.filter(r=>r.arm===arm), stats=rows.map(x=>x.stats).filter(Boolean);
    const sum=k=>stats.reduce((n,x)=>n+(x[k]??0),0);
    sums[arm]={requests:rows.length,measured:stats.length,workerAccepted:rows.filter(x=>x.status==="ok").length,toolFailures:rows.filter(x=>x.executionFailed).length,
      input:sum("i"),cached:sum("c"),writes:sum("w"),output:sum("o"),missedReadFields:stats.filter(x=>x.c===null).length,
      missedWriteFields:stats.filter(x=>x.w===null).length,usd:stats.length===10&&stats.every(x=>x.usd!==null)?sum("usd"):null,
      lowUsd:sum("lowUsd"),highUsd:sum("highUsd")};
  }
  const paired=fixtures.map(({i})=>records.filter(r=>r.i===i));
  const comparable=paired.filter(r=>r.length===2&&r.every(x=>x.picked&&x.status==="ok"));
  const sameAction=comparable.filter(r=>r[0].picked.action===r[1].picked.action).length;
  const sameActionTargetTail=comparable.filter(r=>JSON.stringify(r[0].picked)===JSON.stringify(r[1].picked)).length;
  const summary={model:"gpt-6-luna",sends,cadenceSeconds:cadence/1000,sums,comparable:comparable.length,sameAction,sameActionTargetTail,records};
  writeFileSync("evidence-cache-summary.json",JSON.stringify(summary,null,2));
  out("CACHE_PILOT_RESULT",JSON.stringify({...summary,records:undefined}));
}
