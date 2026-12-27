import test from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const {reviewDurableMemories,recallMemories,rememberActionOutcome,consolidatePersonalExperiences}=await importTypeScript(new URL("../src/memory/index.ts",import.meta.url));
const {measuredMealFacts}=await importTypeScript(new URL("../src/memory/measured-meal-recall.ts",import.meta.url));

test("protected recall visits retained IDs before checking evidence",async()=>{
 const {DB,sqlite}=isolatedWorld();
 try{
  let plan=[];
  const traced={prepare(sql){
   plan=sqlite.prepare("EXPLAIN QUERY PLAN "+sql).all(24,0).map(row=>row.detail);
   return DB.prepare(sql);
  }};
  await recallMemories(traced);
  const retained=plan.findIndex(detail=>detail==="SCAN p");
  const memory=plan.findIndex(detail=>detail.includes("SEARCH m USING INTEGER PRIMARY KEY"));
  const evidence=plan.findIndex(detail=>detail.includes("SEARCH c USING INDEX"));
  assert.ok(retained>=0 && memory>retained && evidence>memory,plan.join("\n"));
 }finally{sqlite.close();}
});

test("daily retention protects supported memories from pruning and respects corrections",async()=>{
 const {DB,sqlite}=isolatedWorld();
 try {
  sqlite.exec(`INSERT INTO events(id,created_at,kind,action,content) VALUES
    (90001,'2026-12-20T10:00:00.000Z','tool','EAT_OK','Measured meal'),
    (90002,'2026-12-20T12:00:00.000Z','tool','EAT_OK','Measured meal'),
    (90003,'2026-12-20T12:01:00.000Z','tool','EAT_OK','Measured meal');
   INSERT INTO consolidated_memories_v2(id,subject,statement,category,confidence,status,memory_kind,reviewed_at)
    VALUES(90001,'food:example','Example food helped fullness.','food',0.8,'retired','semantic','2026-12-20T13:00:00.000Z'),
          (90002,'food:single','A single observation.','food',0.8,'established','semantic','2026-12-20T13:00:00.000Z');
   INSERT INTO memory_evidence_v2(memory_id,event_id,relationship) VALUES
    (90001,90001,'supports'),(90001,90002,'supports'),(90002,90002,'supports'),(90002,90003,'supports');`);
  const now=new Date("2026-12-21T00:15:00Z");
  assert.equal((await reviewDurableMemories(DB,now)).reviewed,true);
  assert.equal((await reviewDurableMemories(DB,now)).reviewed,false);
  assert.deepEqual(sqlite.prepare("SELECT memory_id FROM durable_personal_memories").all().map(r=>r.memory_id),[90001]);
  const recalled=await recallMemories(DB,true);
  assert.equal(recalled.find(m=>m.id===90001).status,"established");
  sqlite.exec("UPDATE consolidated_memories_v2 SET status='contradicted' WHERE id=90001");
  assert.ok(!(await recallMemories(DB,true)).some(m=>m.id===90001));
 }finally{sqlite.close();}
});

test("measured recall combines old and new meals, including neutral and harmful results",async()=>{
 const {DB,sqlite}=isolatedWorld();
 try {
  const meal=(action,target,delta)=>({action,target,result:"applied",changes:[{metric:"fullness",delta}]});
  await rememberActionOutcome(DB,90001,meal("eat_fruit","amber",35));
  await rememberActionOutcome(DB,90002,meal("eat_item","amber",35));
  await rememberActionOutcome(DB,90003,meal("eat_fruit","blue",0));
  await rememberActionOutcome(DB,90004,meal("eat_fruit","red",-18));
  await rememberActionOutcome(DB,90005,meal("eat_item","carrot",25));
  const menu={heldFruit:["amber","blue","red"],edibleItems:["carrot"],pickTreeIds:[]};
  const facts=await measuredMealFacts(DB,menu,[],false);
  assert.deepEqual(facts.map(f=>f.fact),[
    "eat_item(amber): fullness +35 (n=2)","eat_item(blue): fullness unchanged (n=1)",
    "eat_item(carrot): fullness +25 (n=1)","eat_item(red): fullness -18 (n=1)"
  ]);
 }finally{sqlite.close();}
});

test("memory review defaults to high reasoning and allows explicit overrides in previews",async t=>{
 const {DB,sqlite}=isolatedWorld();
 try{
  const now=new Date(),start=new Date(now);
  start.setUTCHours(start.getUTCHours()-1,0,0,0);
  const eventTime=new Date(start.getTime()+1000).toISOString();
  sqlite.prepare("INSERT INTO events(id,created_at,kind,action,content) VALUES(?,?,?,?,?)")
    .run(90001,eventTime,"tool","EAT_OK","Ate carrot.");
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
   requests.push(JSON.parse(init.body));
   return Response.json({choices:[{message:{content:JSON.stringify({reviewSummary:"No proposal.",memories:[]})}}]});
  });
  for(const effort of [undefined,"none","high"]){
   await consolidatePersonalExperiences({DB,OPENAI_API_KEY:"offline",MEMORY_REASONING_EFFORT:effort},now,start.toISOString());
  }
  assert.deepEqual(requests.map(r=>r.reasoning_effort),["high","none","high"]);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM durable_memory_reviews").get().n,0);
 }finally{sqlite.close();}
});
