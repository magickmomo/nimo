import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {isolatedWorld} from "../scripts/isolated-world.mjs";

const {outputFiles} = await build({
  entryPoints:[new URL("../src/reflection-commitment.ts",import.meta.url).pathname],
  bundle:true,platform:"node",format:"esm",write:false,
});
const {persistReflection,resolveReflection,reflectionIntention} =
  await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

const project={kind:"save",title:"Fruit notes",objective:"Compare fruit",nextStep:"Read the existing notes"};
const thought={assessment:"Gather observations across visits.",nextStep:project.nextStep,evidenceEventIds:[1]};
const state=JSON.stringify({tickCount:1,currentGoal:project.objective});
const lease="2026-12-12T09:00:00.000Z";
const prepare = t => {
  const {sqlite,DB}=isolatedWorld();
  t.after(()=>sqlite.close());
  sqlite.prepare("UPDATE world SET next_tick=?,state=? WHERE id=1").run(lease,JSON.stringify({tickCount:0,currentGoal:null}));
  return {DB,sqlite};
};

test("THINK resolves an optional save and reuses intention validation",()=>{
  assert.equal(resolveReflection({kind:"none"},thought,[]),null);
  const commitment=resolveReflection({kind:"save",title:project.title,goal:project.objective},thought,[]);
  assert.deepEqual(commitment,{goal:project.objective,project});
  assert.equal(reflectionIntention(commitment,thought,null).operation,"set");
  assert.throws(()=>resolveReflection({kind:"resume",id:2},thought,[]));
  assert.throws(()=>resolveReflection({kind:"save",title:"Notes",goal:"Compare fruit"},{...thought,nextStep:null},[]));
});

test("a saved project and goal share a lease and an identical retry cannot duplicate work",async t=>{
  const {DB,sqlite}=prepare(t);
  assert.equal(await persistReflection(DB,state,"stale",0,project),false);
  assert.equal(await persistReflection(DB,state,lease,0,project),true);
  assert.equal(await persistReflection(DB,state,lease,0,project),false);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM nimo_projects").get().n,1);
  assert.equal(JSON.parse(sqlite.prepare("SELECT state FROM world").get().state).currentGoal,project.objective);
});

test("a full project list preserves the previous goal",async t=>{
  const {DB,sqlite}=prepare(t);
  sqlite.exec("INSERT INTO nimo_projects(title,objective,next_step) VALUES('A','A','A'),('B','B','B'),('C','C','C')");
  assert.equal(await persistReflection(DB,state,lease,0,project),false);
  assert.equal(JSON.parse(sqlite.prepare("SELECT state FROM world").get().state).currentGoal,null);
});

test("a failed project write rolls back the world change",async t=>{
  const {DB,sqlite}=prepare(t);
  sqlite.exec("CREATE TRIGGER reject_project BEFORE INSERT ON nimo_projects BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
  await assert.rejects(persistReflection(DB,state,lease,0,project),/fixture failure/);
  assert.equal(JSON.parse(sqlite.prepare("SELECT state FROM world").get().state).currentGoal,null);
});

test("a paused project resumes with its original next step",async t=>{
  const {DB,sqlite}=prepare(t);
  sqlite.exec("INSERT INTO nimo_projects(title,objective,next_step,status) VALUES('Notes','Compare fruit','Read notes','paused')");
  assert.equal(await persistReflection(DB,state,lease,0,{kind:"resume",id:1}),true);
  const row=sqlite.prepare("SELECT status,next_step FROM nimo_projects WHERE id=1").get();
  assert.equal(row.status,"active");
  assert.equal(row.next_step,"Read notes");
});
