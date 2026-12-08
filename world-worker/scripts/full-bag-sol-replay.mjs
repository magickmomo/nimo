import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createRequire} from "node:module";
import {constants,createCipheriv,createHash,createPublicKey,publicEncrypt,randomBytes} from "node:crypto";
import {isolatedWorld,loadWorldWorker} from "./isolated-world.mjs";

const CAP=200_000, MAX_CALLS=50; // micropounds, includes tax/FX buffer
const MODEL={luna:"gpt-6-luna",sol:"gpt-6-sol"};
const RATES={[MODEL.luna]:[.125,.5],[MODEL.sol]:[2.5,10]};
const goal="Gather fruit for future food needs.";
const seedTime="2026-12-08T06:37:32.797Z";
const fail="WRITE FAILED: Your bag is full. Free one slot to pick fruit.";
const money=(i,o,[input,output])=>Math.ceil((i*input+o*output)*1.25);
const RealDate=Date;
const [{tick}, tokenLib]=await Promise.all([
  loadWorldWorker(),Promise.resolve(createRequire(import.meta.url)(process.env.REPLAY_TOKENIZER)),
]);
const encoder=tokenLib.getEncoding("o200k_base");
const offline=process.argv.includes("--offline");
const [out,auditOut,pubkeyPath]=process.argv.slice(2);
assert.ok(out&&auditOut&&pubkeyPath,"Expected report, sealed audit and recipient key paths");
const recipient=createPublicKey(readFileSync(pubkeyPath));
assert.equal(recipient.asymmetricKeyType,"rsa");
const audit=[];
function seal(rows){
  const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
  const ciphertext=Buffer.concat([cipher.update(JSON.stringify(rows)),cipher.final()]);
  writeFileSync(auditOut,JSON.stringify({format:"nimo-replay-audit-v1",iv:iv.toString("base64"),
    key:publicEncrypt({key:recipient,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:"sha256"},key).toString("base64"),
    tag:cipher.getAuthTag().toString("base64"),ciphertext:ciphertext.toString("base64")}),{mode:0o600});
}
function category(message){
  if(!message)return "unknown_worker_error";
  if(/Expected exactly one function call/.test(message))return "missing_or_multiple_tool_calls";
  if(/First plan step is not available/.test(message))return "first_plan_step_unavailable";
  if(/Invalid plan|Plan must have/.test(message))return "invalid_plan";
  if(/HTTP [45]/.test(message))return "provider_http_error";
  if(/JSON|Unexpected token/.test(message))return "malformed_json";
  if(/Invalid AI decision/.test(message))return "decision_validation";
  return "other_worker_error";
}
assert.ok(offline||process.env.OPENAI_API_KEY,"Missing replay API credential");
const realFetch=globalThis.fetch, log=console.log, warn=console.warn, error=console.error;
const summary={scenario:"Reconstruction from 06:37 UTC audit #14331; not a full historical database",
  limits:{calls:MAX_CALLS,solCalls:2,gbp:CAP/1e6},offline,calls:[],arms:[]};
let charged=0, stop=null;
function fixture(){
  const w=isolatedWorld(),{sqlite}=w;
  sqlite.exec(`UPDATE world_control SET autonomous_enabled=1;
    UPDATE world_position SET x=1,y=6;
    UPDATE vending_state SET coins=6,inspected_at='2026-12-07';
    INSERT INTO world_food_inventory(fruit,picked_at) VALUES('amber','2026-12-08T06:05:29.462Z');
    INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',3),('crop',0);
    INSERT INTO wildflower_inventory(kind) VALUES('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower');`);
  const tree=sqlite.prepare("UPDATE world_food_trees SET seen_fruit=fruit, stock=?,last_seen_stock=?,last_inspected_at=? WHERE id=?");
  for(const [id,n] of [["tree_001",2],["tree_002",3],["tree_004",2],["tree_005",2]])tree.run(n,n,seedTime,id);
  const stamp=Date.parse(seedTime);
  const attempts=Array.from({length:5},(_,i)=>{
    const r=sqlite.prepare("INSERT INTO events(created_at,kind,content,action) VALUES(?,'tool',?,'WRITE_ERROR')")
      .run(new RealDate(stamp-30_000*(5-i)).toISOString(),fail);
    return {tick:i+1,action:"pick_fruit",status:"failed",eventId:Number(r.lastInsertRowid),outcome:fail,intentionSince:0};
  });
  sqlite.prepare(`UPDATE world SET state=json_set(state,'$.emotions.hunger',0.34,'$.emotions.curiosity',0.94,
    '$.currentGoal',?,'$.lastTick',?,'$.tickCount',5,'$.intentionProgress',json(?)),next_tick=? WHERE id=1`)
    .run(goal,seedTime,JSON.stringify({since:0,attempts,lastTransition:null,familiarExplorationAttempts:65}),seedTime);
  return w;
}
function counts(sqlite){
  const row=sqlite.prepare(`SELECT (SELECT count(*) FROM world_food_inventory) fruits,
    (SELECT count(*) FROM garden_inventory) garden,(SELECT count(*) FROM wildflower_inventory) flowers,
    (SELECT coins FROM vending_state WHERE id=1) coins,
    round(100*(1-json_extract(state,'$.emotions.hunger')),1) fullness FROM world WHERE id=1`).get();
  return {...row,bag:row.fruits+row.garden+row.flowers};
}
const digest=obj=>createHash("sha256").update(JSON.stringify(obj)).digest("hex");
const mock=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}],
  usage:{input_tokens:1200,output_tokens:90}});
async function runArm(pair,arm,limit){
  const {DB,sqlite}=fixture();
  const result={pair,arm,initial:counts(sqlite),turns:[],openingHash:null,securedFruitAfterMakingRoom:null,firstSlotFreed:null};
  summary.arms.push(result);
  const armCalls=()=>summary.calls.filter(c=>c.pair===pair&&c.arm===arm);
  let sim=Date.parse(seedTime), ordinal=0;
  globalThis.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[sim]));}static now(){return sim;}};
  const env={DB,OPENAI_API_KEY:offline?"offline":process.env.OPENAI_API_KEY,OPENAI_MODEL:MODEL.luna,
    ACTION_SEQUENCES:"true",COMPACT_CONTEXT:"true",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true"};
  try {
    globalThis.fetch=async (url,init)=>{
      const p=JSON.parse(init.body);
      if(String(url)!=="https://api.openai.com/v1/responses"||p.model!==MODEL.luna||
        p.tools.some(t=>t.type!=="function"))throw Error("outbound_call_rejected");
      const first=armCalls().length===0;
      if(first){
        const facts=JSON.parse(p.input.split("\n\n")[1]);
        assert.equal(facts.garden.inventoryUsed,9);
        assert.equal(facts.needsPercent.fullness,66);
        assert.deepEqual(facts.perception.position,{x:2,y:7});
        assert.ok(facts.availableActions.includes("pick_fruit"));
        assert.ok(p.input.includes(fail));
        result.openingHash=digest(p);
        const matched=summary.arms.find(a=>a.pair===pair&&a.arm!==arm);
        if(matched)assert.equal(result.openingHash,matched.openingHash);
      }
      p.model=arm==="sol-first"&&first?MODEL.sol:MODEL.luna;
      p.service_tier="default";
      const body=JSON.stringify(p);
      const estimate=encoder.encode(body).length+384;
      if(estimate>6000||p.max_output_tokens>2200){stop="prompt_cap";throw Error(stop);}
      const reserve=money(Buffer.byteLength(body)+4096,p.max_output_tokens,RATES[p.model]);
      if(summary.calls.length>=MAX_CALLS||charged+reserve>CAP||
         (p.model===MODEL.sol&&summary.calls.filter(c=>c.model===MODEL.sol).length>=2)){stop="spend_or_call_cap";throw Error(stop);}
      const entry={pair,arm,turn:ordinal,model:p.model,inputEstimate:estimate,reserved:reserve};
      summary.calls.push(entry);
      charged+=reserve;
      const record={pair,arm,turn:ordinal,model:p.model,requestHash:digest(p)};
      audit.push(record);
      let response;
      try{
        response=offline?(p.model===MODEL.sol?mock("plan_actions",{steps:[
          {action:"discard_wildflower",target:"wildflower",seed:null},
          {action:"pick_fruit",target:"tree_004",seed:null}]})
          :arm==="luna-only"&&ordinal===2?mock("plan_actions",{steps:[{action:"sell_item",target:"crop",seed:null}]})
          :mock("pick_fruit",{treeId:"tree_004",goal,intentDisposition:"keep"})):
          await realFetch(url,{...init,body,redirect:"error"});
      }catch(e){
        record.transportError=e instanceof Error?e.message:"transport error";
        throw e;
      }
      entry.http=record.http=response.status;
      record.raw=await response.clone().text();
      let usage;
      try{usage=JSON.parse(record.raw).usage;}catch{/* preserve even malformed response bodies */}
      if(Number.isSafeInteger(usage?.input_tokens)&&usage.input_tokens>=0&&
        Number.isSafeInteger(usage?.output_tokens)&&usage.output_tokens>=0){
        entry.input=usage.input_tokens;entry.output=usage.output_tokens;
        entry.charged=money(entry.input,entry.output,RATES[p.model]);
        charged+=entry.charged-reserve;
        if(entry.charged>reserve||entry.input>6000)stop="provider_usage_outside_bound";
      }
      return response;
    };
    for(ordinal=1;ordinal<=limit&&!stop;ordinal++){
      const prior=counts(sqlite);
      const r=await tick(env,true);
      const currentAudit=audit.at(-1);
      const hasReply=currentAudit?.pair===pair&&currentAudit.arm===arm&&currentAudit.turn===ordinal;
      if(hasReply){
        const trace=sqlite.prepare("SELECT status,result FROM action_trace WHERE kind='decide' ORDER BY id DESC LIMIT 1").get();
        currentAudit.worker={status:r.status,trace,toolOutcome:r.toolOutcome??null};
        if(r.status==="model_error"){
          const message=trace?.result;
          result.errors??=[];
          result.errors.push({turn:ordinal,http:currentAudit.http??null,code:category(message)});
          // A rejected HTTP-200 reply is a counted turn, not a transport retry.
          // Continue from the actual unchanged world, as the live scheduler does.
        }
      }
      const now=counts(sqlite);
      const outcome=r.toolOutcome??"";
      const trace=sqlite.prepare("SELECT result FROM action_trace WHERE kind='decide' ORDER BY id DESC LIMIT 1").get()?.result;
      const row={turn:ordinal,status:r.status,action:r.action??null,tool:trace?.startsWith("Selected ")&&armCalls().at(-1)?.turn===ordinal?trace.split(" / ")[1]??null:null,
        bag:now.bag,coins:now.coins,fullness:now.fullness,verifiedSale:outcome.startsWith("SELL_ITEM OK"),
        blocked:outcome===fail,picked:outcome.startsWith("PICK OK"),freedSlot:now.bag<prior.bag};
      if(row.freedSlot&&result.firstSlotFreed===null)result.firstSlotFreed=ordinal;
      if(row.picked&&result.firstSlotFreed!==null&&result.securedFruitAfterMakingRoom===null)result.securedFruitAfterMakingRoom=ordinal;
      result.turns.push(row);
      if(r.status==="model_error"&&hasReply&&currentAudit.http===200&&!stop){sim+=30_000;continue;}
      if(!["ok","priority_blocked"].includes(r.status)){stop=stop??r.status;break;}
      sim+=30_000;
    }
  }finally{
    result.final=counts(sqlite);
    result.fullBagFailures=result.turns.filter(t=>t.blocked).length;
    globalThis.Date=RealDate;globalThis.fetch=realFetch;sqlite.close();
  }
}
console.log=console.error=console.warn=()=>{};
try {
  for(const [pair,order,limit] of [[1,["luna-only","sol-first"],offline?3:13],
      [2,["sol-first","luna-only"],12]]){
    if(stop||(offline&&pair===2))break;
    for(const arm of order){if(!stop)await runArm(pair,arm,limit);}
  }
  if(offline){
    assert.equal(summary.arms[0].fullBagFailures,2);
    assert.equal(summary.arms[0].turns.length,3);
    assert.equal(summary.arms[0].errors[0].code,"first_plan_step_unavailable");
    assert.match(audit.find(a=>a.pair===1&&a.arm==="luna-only"&&a.turn===2).raw,/sell_item/);
    assert.equal(summary.arms[1].firstSlotFreed,1);
    assert.equal(summary.arms[1].securedFruitAfterMakingRoom,2);
  }
}catch{
  stop=stop??"driver_check_failed";
  process.exitCode=1;
}finally{
  console.log=log;console.warn=warn;console.error=error;
  summary.conservativeGbp=charged/1e6;summary.stop=stop;
  if(stop)process.exitCode=1;
  seal(audit);
  writeFileSync(out,JSON.stringify(summary,null,2));
  log(JSON.stringify({offline,stop,costGbp:summary.conservativeGbp,modelCalls:summary.calls.reduce((a,c)=>(a[c.model]=(a[c.model]??0)+1,a),{}),
    arms:summary.arms.map(({pair,arm,turns,errors,fullBagFailures,firstSlotFreed,securedFruitAfterMakingRoom,final})=>
      ({pair,arm,decisions:turns.length,errors:errors??[],sales:turns.filter(t=>t.verifiedSale).length,fullBagFailures,firstSlotFreed,securedFruitAfterMakingRoom,final}))}));
}
