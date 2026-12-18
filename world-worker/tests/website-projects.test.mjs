import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript} from "./import-typescript.mjs";
const {executeWebsite,readWebsiteResult,validateWebsiteAction}=await importTypeScript(new URL("../src/website-projects.ts",import.meta.url));
const {TERMINAL}=await importTypeScript(new URL("../../shared/world-model/terminal.ts",import.meta.url));
const {WEBSITE_ACTION}=await importTypeScript(new URL("../src/action-menu.ts",import.meta.url));
const point={x:TERMINAL.x,y:TERMINAL.y+1};
const now=new Date("2026-12-18T12:00:00Z");
const menu={tools:[WEBSITE_ACTION]};
const call={name:WEBSITE_ACTION,operation:"read",slug:"clock",file:"index.html",content:null,offset:0,revision:null,date:null,files:null};
test("website result is retrieved privately on demand and not returned as a public outcome",async()=>{
  const storage=new Map();let calls=0;
  const env={WEBSITE_PROJECTS_ENABLED:"true",ARCHIVES:{
    put:async(k,v)=>storage.set(k,v),
    get:async k=>storage.has(k)?{size:Buffer.byteLength(storage.get(k)),json:async()=>JSON.parse(storage.get(k))}:null,
  },WORKSHOP_WRITER:{fetch:async(url,init)=>{
    calls++;assert.equal(url,"https://workshop.internal/projects");assert.equal(JSON.parse(init.body).operation,"read");
    return Response.json({status:"ok",content:"private source sentinel"});
  }}};
  await assert.rejects(executeWebsite(env,TERMINAL,menu,call,now),/unavailable/);
  await assert.rejects(executeWebsite(env,point,menu,{...call,operation:"publish"},now),/not enabled/);
  assert.equal(calls,0);
  const result=await executeWebsite(env,point,menu,call,now);
  assert.equal(result,"Website project information retrieved.");
  assert.equal((await readWebsiteResult(env,now.toISOString())).content,"private source sentinel");
  assert.equal(await readWebsiteResult(env,"other"),undefined);
  assert.throws(()=>validateWebsiteAction({...call,offset:-1}),/Invalid/);
});
