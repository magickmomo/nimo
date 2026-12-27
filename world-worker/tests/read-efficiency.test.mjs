import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

async function load(file){
 const {outputFiles}=await build({entryPoints:[new URL(file,import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node"});
 return import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
}
test("recall only reads up to four indexed evidence links for a critical need",async()=>{
 const {sqlite,DB}=isolatedWorld();
 const {consolidatedMemories,recallMemories,recallEvidenceIds,memoryEvidence}=await load("../src/memory/consolidated-memory.ts");
 sqlite.exec(`INSERT INTO consolidated_memories_v2(id,subject,statement,category,confidence,status) VALUES
  (601,'food:amber','Amber fruit restores fullness.','food',0.8,'established'),
  (602,'place:bench','The bench is pleasant.','place',0.8,'established');`);
 for(let i=0;i<40;i++){
  const {lastInsertRowid}=sqlite.prepare("INSERT INTO events(kind,action,content) VALUES('tool','EAT_OK',?)").run("verified "+i);
  sqlite.prepare("INSERT INTO memory_evidence_v2(memory_id,event_id) VALUES(601,?),(602,?)").run(lastInsertRowid,lastInsertRowid);
  sqlite.prepare("INSERT INTO episodic_memory(event_id,subject,context_json,outcome_json) VALUES(?,'amber','{}',?)")
    .run(lastInsertRowid,JSON.stringify({fruit:"amber",beforeFullness:20,afterFullness:55,censored:false}));
 }
 const before=await consolidatedMemories(DB);
 const normal=await recallMemories(DB);
 const queries=[];
 const watched={prepare(sql){queries.push(sql);return DB.prepare(sql);}};
 const critical=await recallMemories(watched,true);
 assert.deepEqual(normal.map(x=>x.id),before.map(x=>x.id));
 assert.ok(normal.every(x=>x.need_evidence_json===null));
 const evidence=JSON.parse(critical.find(x=>x.id===601).need_evidence_json);
 assert.deepEqual(evidence.map(e=>e.eventId),await recallEvidenceIds(DB,601));
 const queryPlan=sqlite.prepare("EXPLAIN QUERY PLAN "+queries[0]).all(24,1).map(row=>row.detail).join(" ");
 assert.match(queryPlan,/SEARCH memory_evidence_v2 USING INDEX .*memory_id=\?/);
 assert.match(queryPlan,/SEARCH ep USING INTEGER PRIMARY KEY/);
 const {recallNeedEvidence}=await load("../src/memory/personal-memory-recall.ts");
 assert.match(recallNeedEvidence(critical,{metric:"fullness",improve:"increase",carried:["fruit:amber"],known:[]}).statement,
   /Ate amber fruit.*\+35 percentage points/);
 assert.deepEqual(await recallEvidenceIds(DB,601),(await memoryEvidence(DB,601)).slice(0,4).map(x=>x.id));
});
test("ordered sketchbook query uses the new index and keeps the same public ordering",async()=>{
 const {sqlite,DB}=isolatedWorld();
 const {sketchbookSnapshot}=await load("../src/sketchbook.ts");
 sqlite.exec("INSERT INTO nimo_sketchbook(id,purchase_key,owned_at) VALUES(1,'test','2026-12-05')");
 for(let i=0;i<100;i++)sqlite.prepare("INSERT INTO nimo_sketches(title,intention,status,updated_at) VALUES(?,'Intent','finished',?)").run(i===0?"Sketch":"Sketch ("+(i+1)+")","y"+String(i%20).padStart(2,"0"));
 assert.match(sqlite.prepare("EXPLAIN QUERY PLAN SELECT id,title FROM nimo_sketches ORDER BY updated_at DESC,id ASC LIMIT 60").all().map(r=>r.detail).join(" "),/nimo_sketches_updated/);
 const result=await sketchbookSnapshot(DB,true);
 assert.deepEqual(result.drawings.map(x=>x.id),sqlite.prepare("SELECT id FROM nimo_sketches ORDER BY updated_at DESC,id LIMIT 60").all().map(x=>x.id));
});
test("public snapshot reuses recent terrain but still fetches live world state",async()=>{
 const {DB}=isolatedWorld();
 const worker=await loadWorldWorker();
 const queries=[];
 const watched={prepare(sql){queries.push(sql);return DB.prepare(sql);},batch:DB.batch};
 const terrain={seen:[{x:4,y:6}],visited:[],inspected:[]};
 const read=()=>worker.default.fetch(new Request("https://world.local/snapshot",{headers:{Authorization:"Bearer internal"}}),env,{waitUntil(){}});
 const make=(age)=>({json:async()=>({capturedAt:new Date(Date.now()-age).toISOString(),snapshot:{world:{},position:{x:99,y:99},environmentMemory:terrain}})});
 const env={DB:watched,WORLD_INTERNAL_SECRET:"internal",ARCHIVES:{get:async()=>make(500)}};
 let r=await read();let v=await r.json();
 assert.equal(r.status,200);assert.equal(v.offline,false);
 assert.deepEqual(v.environmentMemory,terrain);assert.notEqual(v.position.x,99);
 assert.ok(!queries.some(sql=>/FROM world_(seen|visited|inspected) ORDER BY/.test(sql)));
 env.ARCHIVES.get=async()=>make(12*60000);env.ARCHIVES.head=async()=>({uploaded:new Date()});
 r=await read();v=await r.json();assert.equal(v.offline,false);
 assert.ok(queries.some(sql=>/FROM world_visited ORDER BY/.test(sql)));
});

test("hourly receipt identity lookup uses existing event primary keys, never an episode scan",()=>{
 const {sqlite}=isolatedWorld();
 try{
  const plan=sqlite.prepare("EXPLAIN QUERY PLAN SELECT event_id,json_extract(outcome_json,'$.entities') AS entities FROM episodic_memory WHERE event_id IN (SELECT value FROM json_each(?))").all("[1,2,3]").map(r=>r.detail).join(" ");
  assert.match(plan,/SEARCH episodic_memory USING INTEGER PRIMARY KEY/);
  assert.doesNotMatch(plan,/SCAN episodic_memory/);
 }finally{sqlite.close();}
});
