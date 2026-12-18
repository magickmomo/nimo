import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {TERMINAL,isByTerminal}=await importTypeScript(new URL("../../shared/world-model/terminal.ts",import.meta.url));
const {TERMINAL_ACTION}=await importTypeScript(new URL("../src/action-menu.ts",import.meta.url));
const {isWalkable,objectAt,shortestPath}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const {saveTerminalProject,withTerminalAction}=await importTypeScript(new URL("../src/terminal.ts",import.meta.url));
const day=new Date("2026-12-09T12:00:00.000Z");
const project={slug:"garden-clock",indexHtml:"<h1>Private fixture sentinel</h1>",readme:"A clock",stylesheet:null,script:null};
test("Terminal occupies just its own tile; only cardinal adjacent tiles may write",async()=>{
  const near={x:TERMINAL.x,y:TERMINAL.y+1},far={x:TERMINAL.x+1,y:TERMINAL.y+1};
  const base={tools:["travel_to"]};
  assert.equal(objectAt(TERMINAL).id,TERMINAL.id);
  assert.equal(isWalkable(TERMINAL),false);
  assert.ok(isByTerminal(near)&&shortestPath({x:4,y:4},near));
  assert.equal(isByTerminal(far),false);
  assert.equal(isByTerminal(TERMINAL),false);
  assert.equal(withTerminalAction(base,far,true),base);
  assert.equal(withTerminalAction(base,near,false),base);
  assert.deepEqual(withTerminalAction({tools:[]},near,true).tools,[]);
  const menu=withTerminalAction(base,near,true);
  assert.ok(menu.tools.includes(TERMINAL_ACTION));
  let calls=0;
  const env={TERMINAL_ENABLED:"true",WORKSHOP_WRITER:{fetch:async()=>{calls++;return Response.json({status:"saved"});}}};
  await assert.rejects(saveTerminalProject(env,far,menu,project,day),/not available/);
  await assert.rejects(saveTerminalProject(env,near,base,project,day),/not available/);
  await assert.rejects(saveTerminalProject(env,near,menu,{...project,slug:"../bad"},day),/Invalid/);
  assert.equal(calls,0);
});
test("a real isolated garden turn offers source drafting at Terminal only; nothing private reaches public events",async t=>{
  t.mock.timers.enable({apis:["Date"],now:day});
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  let requestCount=0,saves=0;
  const requestSizes=[];
  const steps=["remember",TERMINAL_ACTION,TERMINAL_ACTION];
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
    const req=JSON.parse(init.body);
    const name=steps.shift();
    assert.equal(req.tools.some(tool=>tool.name===TERMINAL_ACTION),name===TERMINAL_ACTION);
    assert.ok(!req.tools.some(tool=>tool.name==="observe"));
    requestCount++;
    requestSizes.push(Buffer.byteLength(init.body));
    return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(name===TERMINAL_ACTION?
      {...project,goal:"Private fixture sentinel",intentDisposition:"keep"}:{text:"Looking around",intentDisposition:"keep"})}]});
  });
  const env={DB,OPENAI_API_KEY:"local-fixture",COMPACT_CONTEXT:"true",TERMINAL_ENABLED:"true",
    WORKSHOP_WRITER:{fetch:async(url,init)=>{
      saves++;
      assert.equal(url,"https://workshop.internal/drafts");
      assert.equal(init.method,"POST");
      assert.deepEqual(JSON.parse(init.body),{date:"2026-12-09",project});
      return Response.json({status:"saved"});
    }}};
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(0,0);
  assert.equal((await tick(env,true)).status,"ok");
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(TERMINAL.x,TERMINAL.y+1);
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(requestCount,3);
  assert.equal(saves,2);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='TERMINAL_DRAFT_SAVED'").get().n,2);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE content LIKE '%Private fixture sentinel%'").get().n,0);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM world WHERE state LIKE '%Private fixture sentinel%'").get().n,0);
  console.log("Terminal replay input bytes (away / nearby / repeat same day)",requestSizes.join(", "));
});
