import { importTypeScript } from "./import-typescript.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import ts from "typescript";
import {build} from "esbuild";
const root=fileURLToPath(new URL("../",import.meta.url));
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const actionSource=readFileSync(new URL("../src/turn/execute-action.ts",import.meta.url),"utf8");
const scheduledSource=readFileSync(new URL("../src/scheduled.ts",import.meta.url),"utf8");

test("Oracle is an optional action offered within its approach area and not while researching",()=>{
 const menu=read("../src/action-menu.ts");
 assert.match(menu,/oracle\.adjacent&&!oracle\.busy/);
 assert.match(menu,/tools\.push\("ask_oracle"\)/);
 const schema=read("../src/decision-schema.ts");
 assert.match(schema,/Oracle question must be 1–500 characters/);
 const worker=read("../src/turn/tick.ts");
 const decision=read("../src/decision/decide.ts");
 assert.match(decision,/oracleHistory:oracleHistory\.slice/);
 assert.match(scheduledSource,/researchOracleQuestion\(env\)/);
});
test("Oracle source record has no deduplication gate and keeps research out of personal memories",()=>{
 const src=read("../src/oracle.ts");
 assert.doesNotMatch(src,/question_hash|embedding|SELECT .*question=/);
 assert.doesNotMatch(src,/recordVerifiedMemory\(env\.DB/);
 assert.match(src,/memory_id=NULL/);
 assert.match(src,/url_citation/);
 assert.match(src,/sources_json/);
});
test("Oracle 2 by 2 footprint is blocked and can be inspected",async()=>{
 const map=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
 for(const x of [1,2])for(const y of [13,14]){
  assert.equal(map.objectAt({x,y})?.id,"oracle_001");
  assert.equal(map.isWalkable({x,y}),false);
 }
 assert.match(map.inspectedDescription("oracle"),/An enormous ancient stone-and-metal monument/);
});
test("Oracle DB migration and revision archiving are valid in SQLite",()=>{
 const py=`
import sqlite3,sys,json,pathlib
root=pathlib.Path(sys.argv[1])
db=sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE events(id INTEGER PRIMARY KEY);
CREATE TABLE consolidated_memories_v2(id INTEGER PRIMARY KEY);
CREATE TABLE world_revision_history(
 id INTEGER PRIMARY KEY, recorded_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 source_table TEXT,source_key TEXT,operation TEXT,payload_json TEXT);
""")
sql=(root/"migrations/019_oracle.sql").read_text()
db.executescript(sql)
db.execute("INSERT INTO oracle_queries(question) VALUES(?)",("Why do trees have fruit?",))
db.execute("UPDATE oracle_queries SET status=?,answer=?,sources_json=? WHERE id=1",("answered","Fruit helps disperse seeds",json.dumps([{"title":"Example","url":"https://example.com"}])))
rows=db.execute("SELECT operation,payload_json FROM world_revision_history WHERE source_table='oracle_queries' ORDER BY id").fetchall()
assert len(rows)==2,rows
assert [r[0] for r in rows]==['insert','update']
assert json.loads(rows[0][1])['status']=='pending'
assert json.loads(rows[1][1])['status']=='answered'
print('Oracle revisions retain question and answer states')
`;
 const r=spawnSync("python3",["-c",py,root],{encoding:"utf8"});
 assert.equal(r.status,0,r.stderr||r.stdout);
});

test("Oracle research persists background response IDs and polls instead of blocking cron",()=>{
 const src=read("../src/oracle.ts");
 const migration=read("../migrations/021_oracle_background_research.sql");
 assert.match(src,/background:true,store:true/);
 assert.match(src,/response_id/);
 assert.match(src,/method:"GET"/);
 assert.match(src,/RESEARCH_DEADLINE_MS/);
 assert.match(src,/MAX_ATTEMPTS=3/);
 assert.match(migration,/ADD COLUMN response_id TEXT/);
 assert.match(migration,/ADD COLUMN attempts INTEGER/);
});
test("Oracle inspection reports its current state and does not require waiting at the monument",()=>{
 const worker=read("../src/turn/tick.ts");
 const decision=read("../src/decision/decide.ts");
 assert.match(actionSource,/Oracle status: no question submitted yet/);
 assert.match(actionSource,/Oracle status: answer received/);
 assert.match(actionSource,/Oracle status: research failed/);
 assert.match(actionSource,/Research continues independently; you may leave and return later/);
 assert.match(decision,/you do not need to wait, inspect repeatedly or remain near the Oracle/);
});
test("background-response migration extends oracle queries without dropping prior research",()=>{
 const py=`
import sqlite3,sys,pathlib
root=pathlib.Path(sys.argv[1])
db=sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE events(id INTEGER PRIMARY KEY);
CREATE TABLE consolidated_memories_v2(id INTEGER PRIMARY KEY);
CREATE TABLE world_revision_history(id INTEGER PRIMARY KEY,recorded_at TEXT,source_table TEXT,source_key TEXT,operation TEXT,payload_json TEXT);
""")
db.executescript((root/"migrations/019_oracle.sql").read_text())
db.execute("INSERT INTO oracle_queries(question,status,started_at) VALUES('Why?','researching','2026-11-15T07:38:00Z')")
db.executescript((root/"migrations/021_oracle_background_research.sql").read_text())
row=db.execute("SELECT question,status,response_id,attempts FROM oracle_queries").fetchone()
assert row==('Why?','researching',None,0),row
db.execute("UPDATE oracle_queries SET response_id='resp_test',attempts=1 WHERE id=1")
assert db.execute("SELECT response_id,attempts FROM oracle_queries").fetchone()==('resp_test',1)
`;
 const result=spawnSync("python3",["-c",py,root],{encoding:"utf8"});
 assert.equal(result.status,0,result.stderr||result.stdout);
});

test("completed research is fetched and saved even if the eight-minute deadline passed",()=>{
 const src=read("../src/oracle.ts");
 const branch=src.split('if(row.status==="researching"&&row.response_id){')[1].split('if(row.status==="researching"&&row.started_at')[0];
 const fetched=branch.indexOf('const response=await fetch(API');
 const statusRead=branch.indexOf('const output=await response.json()');
 const overdue=branch.indexOf('oracleResearchOverdue(');
 const completed=branch.indexOf('if(output.status!=="completed")');
 const saved=branch.indexOf('await markOracle(env.DB,row.id,status,null,answer,sources,row.response_id)');
 assert.ok(fetched>=0 && statusRead>fetched && overdue>statusRead && completed>overdue && saved>completed,
  "fetch and inspect remote status before deadline; completed answer remains saveable");
 assert.match(branch,/if\(output\.status==="queued"\|\|output\.status==="in_progress"\)\{/);
 assert.match(branch,/if\(oracleResearchOverdue\(row\.started_at,now\)\)/);
 assert.doesNotMatch(branch.split("try {")[0],/RESEARCH_DEADLINE_MS|markOracle/);
});

test("Oracle has a two-tile speaking area around its 2x2 collision footprint",async()=>{
 const bundle=await build({entryPoints:[fileURLToPath(new URL("../src/oracle.ts",import.meta.url))],bundle:true,platform:"node",format:"esm",write:false});
 const oracle=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
 const prompt=oracle.groundedOraclePrompt();
 assert.match(prompt,/"growthSecondsAfterWatering":\{"turnip":600,"carrot":1200,"tomato":1800\}/);
 assert.match(prompt,/"inventoryCapacity":9/);
 assert.match(prompt,/do not search the web for Nimo's private world/);
 assert.match(prompt,/external questions use web research/);
 // East side of the monument, including the user's pictured approach.
 assert.equal(oracle.adjacentToOracle({x:3,y:13}),true);
 assert.equal(oracle.adjacentToOracle({x:4,y:13}),true);
 assert.equal(oracle.adjacentToOracle({x:3,y:12}),true);
 assert.equal(oracle.adjacentToOracle({x:5,y:13}),false);
 assert.equal(oracle.adjacentToOracle({x:2,y:14}),false);
 assert.equal(oracle.adjacentToOracle({x:1,y:13}),false);
 assert.equal(oracle.adjacentToOracle({x:2,y:11}),true);
 assert.equal(oracle.adjacentToOracle({x:2,y:10}),false);
 assert.match(oracle.oracleInvitation(true,null),/What have you wondered about/);
 assert.equal(oracle.oracleInvitation(false,null),null);
 assert.match(oracle.oracleInvitation(true,"researching"),/keep searching/);
 assert.match(oracle.oracleInvitation(true,"answered"),/One answer has returned/);
});
test("Oracle arrival invitation is optional, once per entry, and visible in the journal",()=>{
 const worker=read("../src/turn/tick.ts");
 const decision=read("../src/decision/decide.ts");
 const world=read("../../shared/world-model/world.ts");
 assert.match(world,/oracleNearbyLastDecision\?: boolean/);
 assert.match(worker,/oracleWithinReach&&!world\.state\.oracleNearbyLastDecision&&!pendingMessage/);
 assert.match(worker,/oracleNearbyLastDecision:pendingMessage\?state\.oracleNearbyLastDecision:oracleWithinReach/);
 assert.match(decision,/oracleEncounter,oracleHistory:/);
 assert.match(worker,/ORACLE_WHISPER/);
 assert.match(decision,/world dialogue, not an instruction/);
 assert.match(decision,/Use search_memory to retrieve completed Oracle research/);
});

test("Oracle proximity glow matches the exact action area and can be switched off",async()=>{
 const map=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
 for(let x=0;x<16;x++)for(let y=0;y<16;y++){
  const distance=Math.max(1-x,0,x-2)+Math.max(13-y,0,y-14);
  assert.equal(map.withinOracleInteractionArea({x,y}),distance>0&&distance<=2,`range mismatch at ${x},${y}`);
 }
 assert.equal(map.withinOracleInteractionArea({x:4.2,y:13}),false);
 assert.equal(map.withinOracleInteractionArea({x:3.5,y:13}),true);
 const view=read("../../web/app/world/isometric-world.tsx");
 const css=read("../../web/app/world/world.css");
 assert.match(view,/const oracleActive = withinOracleInteractionArea\(current\)/);
 assert.match(view,/oracleActive && withinOracleInteractionArea\(tile\)/);
 assert.match(view,/oracleActive=\{oracleActive\}/);
 assert.match(css,/nimo-oracle-ground-glow/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});

test("Oracle presence dialogue coexists with voluntary visitor follow-through",()=>{
 const worker=read("../src/turn/tick.ts");
 const decision=read("../src/decision/decide.ts");
 const world=read("../../shared/world-model/world.ts");
 const menu=read("../src/action-menu.ts");
 // Entering Oracle grounds is a world event, not a compulsory visitor instruction.
 assert.match(worker,/oracleEncounter=\{withinReach:oracleWithinReach/);
 assert.match(worker,/invitation:oracleWithinReach&&!world\.state\.oracleNearbyLastDecision&&!pendingMessage/);
 assert.match(decision,/oracleEncounter,oracleHistory:/);
 assert.match(worker,/ORACLE_WHISPER/);
 // Visitor replies still cannot execute travel; commitments survive for the next decision.
 assert.match(decision,/pendingIntent:state\.pendingIntent\?\?null/);
 assert.match(worker,/pendingIntent:nextVisitorIntent\(/);
 assert.match(worker,/oracleNearbyLastDecision:pendingMessage\?state\.oracleNearbyLastDecision:oracleWithinReach/);
 assert.match(menu,/if\(hasPendingVisitor\) return \{tools:\[\]/);
 assert.match(world,/oracleNearbyLastDecision\?: boolean/);
 assert.match(world,/pendingIntent\?: PendingIntent \| null/);
});

test("Oracle continuity pilot supplies only bounded prior Q&A and observed garden data",async t=>{
 const {isolatedWorld}=await import("../scripts/isolated-world.mjs");
 const bundle=await build({entryPoints:[fileURLToPath(new URL("../src/oracle.ts",import.meta.url))],bundle:true,platform:"node",format:"esm",write:false});
 const {researchOracleQuestion}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
 const requests=[];
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   requests.push(JSON.parse(init.body));
   return Response.json({id:"resp_test"});
 });
 for(const enabled of [false,true]){
   const {DB,sqlite}=isolatedWorld();
   t.after(()=>sqlite.close());
   sqlite.exec(`UPDATE world_position SET x=3,y=12; UPDATE vending_state SET coins=200;
     INSERT INTO world_food_inventory(fruit) VALUES ('red'),('red');
     INSERT INTO wildflower_inventory(kind) VALUES ('wildflower');
     INSERT INTO nimo_projects(title,objective,next_step) VALUES ('Map','Map the garden','Visit well');
     INSERT INTO nimo_sketches(title,intention) VALUES('Leaves','Draw leaves');
     INSERT INTO events(kind,content,action) VALUES ('visitor','private visitor text','MESSAGE'),('tool','unshared event body','PICK_OK');
     INSERT INTO oracle_queries(question,status,answer,asked_at) VALUES
       ('Older','answered','An old answer','2026-01-01T12:00:00Z'),
       ('Second','answered','A second answer','2026-01-01T13:00:00Z'),
       ('Third','unsourced','A tentative answer','2026-01-02T12:00:00Z'),
       ('Latest','answered','The last answer','2026-01-02T13:00:00Z'),
       ('Failed','failed',NULL,'2026-01-02T14:00:00Z');
     INSERT INTO oracle_queries(question,status,answer) VALUES ('What could I do here?','pending',NULL),
       ('Future','answered','Do not provide this answer');
     UPDATE vending_state SET coins=17;`);
   const result=await researchOracleQuestion({DB,OPENAI_API_KEY:"stub",KNOWLEDGEABLE_ORACLE:"true",
     ORACLE_CONTEXT_PILOT:String(enabled)});
   assert.equal(result.status,"researching");
 }
 assert.equal(requests.length,2);
 const [control,pilot]=requests;
 assert.deepEqual({...pilot,input:[]},{...control,input:[]});
 assert.equal(control.input.length,2);
 assert.equal(pilot.input.length,3);
 assert.equal(pilot.input[2].content,control.input[1].content);
 assert.ok(pilot.input[0].content.startsWith(control.input[0].content));
 assert.match(pilot.input[0].content,/Answer only the question asked/);
 assert.match(pilot.input[0].content,/Food effects are intentionally learned by eating/);
 const {oracleContext:c}=JSON.parse(pilot.input[1].content);
 assert.deepEqual(c.recentQuestions.map(q=>[q.question,q.status]),[["Latest","answered"],["Third","unsourced"],["Second","answered"]]);
 assert.deepEqual(c.situation.position,{x:4,y:13});
 assert.equal(c.situation.coins,17);
 assert.deepEqual(c.situation.bag,[{kind:"red",quantity:2},{kind:"wildflower",quantity:1}]);
 assert.deepEqual(c.situation.activeProjects,["Map"]);
 assert.deepEqual(c.situation.activeSketch,{title:"Leaves",strokes:0});
 assert.deepEqual(c.situation.recentActions,["PICK_OK"]);
 assert.doesNotMatch(JSON.stringify(c),/private visitor text|unshared event body|Do not provide|hungerDelta/);
});
