import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const compiled=ts.transpileModule(read("../lib/garden-account.ts"),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {readGardenAccount}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));

test("garden and header share the initial owner lookup and badge, including badge failure",async t=>{
 const calls=[];
 let failBadge=false;
 t.mock.method(globalThis,"fetch",async path=>{
   calls.push(path);
   if(path==="/api/world/session")return Response.json({authenticated:true,passwordSession:true});
   return failBadge?new Response("",{status:503}):Response.json({pending:2});
 });
 const first=readGardenAccount();
 assert.equal(readGardenAccount(),first);
 assert.deepEqual(await first,{session:{authenticated:true,passwordSession:true},pending:2});
 assert.deepEqual(calls,["/api/world/session","/api/world/requests"]);
 failBadge=true;
 assert.deepEqual(await readGardenAccount(),{session:{authenticated:true,passwordSession:true},pending:0});
});

test("opening cover blocks the layout and toolbar, waits for the map, and can be retried",()=>{
 const page=read("../app/world/page.tsx"), css=read("../app/world/world.css"), map=read("../app/world/isometric-world.tsx");
 assert.match(page,/!initialLoading&&accountReady&&controlsReady&&\(!data\|\|\(mapReady&&journal.firstPageReady\)\)/);
 assert.match(page,/garden-opening-screen" role="status"/);
 assert.match(page,/inert=\{opening\} className=\{\x60world-layout/);
 assert.match(page,/onClick=\{retryOpening\}/);
 assert.match(css,/\.garden-opening-screen\{\s*position:fixed;inset:0;z-index:/);
 assert.match(css,/data-opening="true"\]\) \.site-header/);
 assert.match(map,/usesThreeRenderer\(window.location.search\)[\s\S]*?three.status==="loading"\)\)return/);
});
