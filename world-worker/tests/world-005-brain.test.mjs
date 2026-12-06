import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {sqliteAdapter} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const {World005Preview}=await importTypeScript(new URL("../src/world-005/entry.ts",import.meta.url));
const {blankSave}=await importTypeScript(new URL("../src/world-005/state.ts",import.meta.url));
const schema=readFileSync(new URL("../migrations-world-005/0001_blank_cognition.sql",import.meta.url),"utf8");

test("the isolated Worker chooses actions, consolidates evidence and recalls it after restart",async t=>{
  t.mock.timers.enable({apis:["Date"],now:new Date("2026-12-06T14:00:00Z")});
  const sqlite=new DatabaseSync(":memory:");
  const otherWorld=new DatabaseSync(":memory:");
  for (const database of [sqlite,otherWorld]) database.exec(schema);
  otherWorld.exec("INSERT INTO events(kind,action,content) VALUES('tool','INSPECT_OK','PREVIOUS_WORLD_SENTINEL')");
  sqlite.exec("UPDATE personal_memory_cursor SET updated_at='2026-12-06T12:00:00.000Z'");
  // Start beside the new shop footprint while keeping cognition blank.
  const data=new Map([["world-005-preview:v1",{...blankSave(),position:{x:2,y:1}}]]);
  const storage={
    get:async key=>structuredClone(data.get(key)),
    put:async (key,value)=>{data.set(key,structuredClone(value));},
    transaction:async callback=>callback(storage),
  };
  const env={WORLD_005_MEMORY:sqliteAdapter(sqlite),W005_OPENAI_API_KEY:"fixture"};
  let worker=new World005Preview({storage},env);
  const request=(path,body)=>worker.fetch(new Request("http://localhost"+path,body===undefined?{}:{
    method:"POST",body:JSON.stringify(body),
  }));
  const call=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}],
    usage:{input_tokens:350,output_tokens:50}});
  let decisions=0;
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    const payload=JSON.parse(init.body);
    assert.doesNotMatch(init.body,/PREVIOUS_WORLD_SENTINEL/);
    if (url.endsWith("/chat/completions")){
      const context=JSON.parse(payload.messages[1].content);
      assert.equal(context.experiences[0].verified,true);
      return Response.json({choices:[{message:{content:JSON.stringify({
        reviewSummary:"The shop prices are useful.",
        memories:[{operation:"create",subject:"shop:prices",statement:"The shop lists shovel and seed prices.",
          category:"object",kind:"semantic",contradicts:[],confidence:0.8,evidenceIds:[1]}],
      })}}],usage:{prompt_tokens:400,completion_tokens:150}});
    }
    const context=JSON.parse(payload.input.split("\n\n").at(-1));
    decisions++;
    if (decisions===1){
      assert.deepEqual(context.recentMemories,[]);
      assert.deepEqual(context.recentEvents,[]);
      return call("inspect",{item:"shop"});
    }
    assert.match(context.recentMemories[0].statement,/shovel and seed prices/);
    assert.deepEqual(context.recentMemories[0].evidenceIds,[1]);
    return call("write_journal",{text:"I found a shop beside the entrance."});
  });

  const fresh=(await (await request("/audit")).json()).brain.counts;
  assert.deepEqual({...fresh},{journal:0,episodic:0,object:0,semantic:0,reflective:0});
  const first=await request("/brain-turn",{id:"first"});
  assert.equal(first.status,200,await first.clone().text());
  assert.equal((await first.json()).trace.outcomeSubject,"shop");
  const review=await request("/consolidate",{});
  assert.equal(review.status,200,await review.clone().text());
  assert.equal((await review.json()).review.stored,1);

  worker=new World005Preview({storage},env);
  const replay=await request("/brain-turn",{id:"first"});
  assert.equal((await replay.json()).replayed,true);
  const second=await request("/brain-turn",{id:"second"});
  assert.equal(second.status,200,await second.clone().text());
  assert.equal((await second.json()).version,2);
  assert.equal(decisions,2);
  const audit=await (await request("/audit?id=second")).json();
  assert.equal(audit.audit.usage.input_tokens,350);
  assert.equal(audit.trace.mental.action,"write_journal");
  const snapshot=await (await request("/snapshot")).text();
  assert.doesNotMatch(snapshot,/I found a shop|recentMemories|seedPackets":\[/);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='WRITE_JOURNAL'").get().n,1);
});
