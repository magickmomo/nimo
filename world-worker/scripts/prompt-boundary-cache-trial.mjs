import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createRequire} from "node:module";
import {setTimeout as sleep} from "node:timers/promises";
import {isolatedWorld,loadWorldWorker} from "./isolated-world.mjs";
const {getEncoding}=createRequire(import.meta.url)("/tmp/nimo-pilot-tokenizer/node_modules/js-tiktoken");
const enc=getEncoding("o200k_base"), paid=process.argv.includes("--paid");
const key=process.env.OPENAI_API_KEY, run=process.env.GITHUB_RUN_ID;
const draft=readFileSync(process.env.TRIAL_DRAFT,"utf8").trim();
assert.ok(!paid||(key&&/^\d+$/.test(run)));
const {tick}=await loadWorldWorker(), http=globalThis.fetch, log=console.log.bind(console);
console.log=()=>{};
const stableRules="Documents use lowercase .txt paths, max 2,000 characters and 100 files. The canvas is 240×180. Artwork inspection costs 10 garden coins, once per finished drawing. Up to three unfinished projects.";
const fuller=`UPDATE world SET state=json_set(state,'$.currentGoal','Draw a map of the garden');
  UPDATE vending_state SET inspected_at=CURRENT_TIMESTAMP;
  INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture');
  INSERT INTO nimo_sketches(title,intention) VALUES ('Garden map','Draw the paths');
  INSERT INTO nimo_projects(title,objective,next_step) VALUES ('Map','Draw a garden map','Visit the well');
  INSERT INTO garden_inventory(kind) VALUES ('watering_can'),('carrot_seeds'),('carrot');
  UPDATE world_food_trees SET last_seen_stock=1,seen_fruit=fruit,last_inspected_at=CURRENT_TIMESTAMP;
  UPDATE garden_plots SET planted_at=0,watered_at=0;`;
const rest="UPDATE world SET state=json_set(state,'$.emotions.hunger',0.7); INSERT INTO world_food_inventory(fruit) VALUES ('red'),('amber');";
const fixtures=[
  {x:4,y:4,sql:"",kind:"first"},
  {x:4,y:4,sql:"",kind:"same schema"},
  {x:7,y:4,sql:fuller,kind:"changed destinations"},
  {x:7,y:4,sql:fuller,kind:"same schema"},
  {x:7,y:4,sql:fuller+rest,kind:"goal review",review:true},
  {x:7,y:4,sql:fuller+rest,kind:"same review schema",review:true},
];
function transform(req){
  const split=req.input.indexOf("\n\n"), instructions=req.input.slice(0,split), stop="results appear next turn.", cut=instructions.indexOf(stop);
  const mode=instructions.match(/Choose one offered tool; (.*?) Use verified outcomes/)?.[1];
  const oracle=instructions.split("\n").find(l=>l.includes("free questions")||l.includes("research is free"));
  assert.ok(cut>0&&mode&&oracle);
  return {...req,input:draft+"\n\n"+stableRules+"\n\nChoose one offered tool. "+mode+"\n"+oracle+instructions.slice(cut+stop.length)+req.input.slice(split)};
}
function cost(usage){
  if(!Number.isInteger(usage?.input_tokens)||!Number.isInteger(usage?.output_tokens))return null;
  const i=usage.input_tokens,o=usage.output_tokens,d=usage.input_tokens_details,c=d?.cached_tokens??null,w=d?.cache_write_tokens??null;
  const long=d?.cache_write_tokens_details?.ttl_12h_tokens??0;
  const amount=(cached,writes,longWrites)=>((i-cached-writes)*.10+cached*.01+(writes-longWrites)*.125+longWrites*.25+o*.50)/1e6;
  return {i,o,c,w,lowUsd:amount(c??i,w??0,long),highUsd:amount(c??0,w??i-(c??0),long)};
}
let sends=0;
const records=[];
const schemas={full:{},boundary:{}};
const fake=()=>Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{action:"remember",text:"Noted.",intentDisposition:"keep"},next:[]})}]});
async function one(f, idx, arm, stub) {
  const {DB,sqlite}=isolatedWorld();
  sqlite.exec("UPDATE world_position SET x="+f.x+",y="+f.y+"; UPDATE vending_state SET coins=20; UPDATE world_settings SET hunger_rate=0; "+f.sql);
  sqlite.prepare("INSERT INTO events(id,kind,action,content,created_at) VALUES(?,'tool','EAT_OK',?,CURRENT_TIMESTAMP)").run(900+idx,"Ate amber fruit. Fullness rose by 35 points.");
  let sent,usage,status,wire,est;
  const began=Date.now();
  globalThis.fetch=async(url,init)=>{
    if(String(url)!=="https://api.openai.com/v1/responses"||sent)return new Response(null,{status:503});
    sent=true;
    const baseline=JSON.parse(init.body);
    assert.equal(baseline.model,"gpt-6-luna");assert.equal(baseline.max_output_tokens,2200);
    wire=arm==="full"?transform(baseline):baseline;
    est=enc.encode(JSON.stringify(wire)).length;
    assert.ok(est<=8000,"Full wire request above 8,000 estimated tokens");
    if(stub)return fake();
    // More than 2x the listed worst-case standard price per bounded call.
    assert.ok((sends+1)*.004<=.05); sends++;
    const r=await http(url,{...init,signal:AbortSignal.timeout(60_000),
      body:JSON.stringify({...wire,store:false,prompt_cache_key:"nimo-full-prompt-"+run+"-"+arm})});
    const j=await r.clone().json().catch(()=>null);status=r.status;usage=cost(j?.usage);
    if(!r.ok) {
      const safe=x=>typeof x==="string"&&/^[a-zA-Z0-9_.\[\]-]{1,90}$/.test(x)?x:null;
      log("FULL_CACHE_PROVIDER_ERROR",JSON.stringify({idx,arm,status,code:safe(j?.error?.code),param:safe(j?.error?.param)}));
    }
    return r;
  };
  try {
    const result=await tick({DB,OPENAI_API_KEY:stub?"offline":key,OPENAI_MODEL:"gpt-6-luna",
      STABLE_TRAVEL_PILOT:"true",ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",FAST_ACTION_QUEUE:"true",
      INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",
      REFLECTION_COMMITMENTS:"true",REFLECTION_FOLLOW_THROUGH:"true",COMPACT_CONTEXT:"true",
      EXPERIMENT_GOAL_REVIEW:String(!!f.review),EXPERIMENT_WORLD_PROMPT:arm==="boundary"?draft:undefined,TERMINAL_ENABLED:"true",WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}},true);
    assert.ok(wire&&est,"No request captured");
    const schema=JSON.stringify(wire.tools);
    if(stub) {
      schemas[arm][idx]=schema;
      if(arm==="boundary"){
        assert.ok(wire.input[0].content[0].text.startsWith(draft));
        assert.equal(wire.input[0].content[0].prompt_cache_breakpoint.mode,"explicit");
        assert.equal(schema,schemas.boundary[0]);
      }
      log("PREFLIGHT",JSON.stringify({idx,arm,est,sameAsPrevious:idx?schemas[arm][idx-1]===schema:null}));
      return;
    }
    const trace=sqlite.prepare("SELECT metadata FROM action_trace WHERE kind='decide' ORDER BY id DESC LIMIT 1").get();
    const meta=JSON.parse(trace?.metadata??"{}");
    const meaningful=sqlite.prepare("SELECT action FROM events WHERE id>? AND kind='tool' ORDER BY id").all(900+idx).map(x=>x.action).filter(a=>/^(EAT_OK|PICK_OK|SKETCH_(DRAWN|STARTED|FINISHED)|GALLERY_ARTWORK_HUNG|TERMINAL_DRAFT_SAVED|ORACLE_ASK|HARVEST|PURCHASE_OK|SALE_OK|TRAVEL_FOR_ACTION)/.test(a??""));
    const rec={idx,arm,kind:f.kind,status,usage,est,sameAsPrevious:idx?schemas[arm][idx-1]===schema:null,accepted:result.status==="ok",reason:meta.reasonCode??null,meaningful,startedAt:new Date(began).toISOString()};
    records.push(rec);
    writeFileSync("full-cache-results.json",JSON.stringify({records,sends},null,2));
    log("FULL_CACHE_STEP",JSON.stringify(rec));
    if(status!==200||!usage)throw Error("Stopped after a provider error or missing usage; no retry.");
  }finally{globalThis.fetch=http;sqlite.close();}
}
for(let i=0;i<fixtures.length;i++)for(const a of ["full","boundary"])await one(fixtures[i],i,a,true);
if(paid){
  const start=Date.now();
  for(let i=0;i<fixtures.length;i++){
    if(i)await sleep(Math.max(0,start+i*120_000-Date.now()));
    for(const a of i%2?["boundary","full"]:["full","boundary"])await one(fixtures[i],i,a,false);
  }
  log("FULL_CACHE_DONE",JSON.stringify({sends}));
}
