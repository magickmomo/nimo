import ts from "typescript";
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");

test("historical journal uses bounded keyset pagination and fixed time windows",()=>{
  const worker=read("../../world-worker/src/journal/events.ts");
  assert.match(worker,/const seconds:Record<string,number>=\{"1h":3600,"6h":21600,"24h":86400,"all":0\}/);
  assert.match(worker,/id < \?/);
  assert.match(worker,/ORDER BY id DESC LIMIT \?/);
  assert.match(worker,/limit\+1/);
  assert.match(worker,/nextCursor/);
  assert.match(worker,/created_at >= \?/);
  assert.match(worker,/kind IN \('thought','tool','belief','identity'\)/);
  assert.match(worker,/action <> 'REQUEST'/);
});
test("journal UI fetches old events on demand instead of scanning full history on each snapshot",()=>{
  const ui=read("../app/world/world-journal-panel.tsx");
  const proxy=read("../app/api/world/journal/route.ts");
  assert.match(ui,/Last hour/);
  assert.match(ui,/Last 6 hours/);
  assert.match(ui,/Last 24 hours/);
  assert.match(ui,/Most recent/);
  assert.match(ui,/Load earlier events/);
  assert.match(ui,/\/api\/world\/journal\?/);
  assert.match(proxy,/WORLD_INTERNAL_SECRET/);
  assert.match(proxy,/Cache-Control":"no-store"/);
});

test("journal rendering distinguishes goal updates from real observations",async()=>{
  const {outputText}=ts.transpileModule(read("../lib/world-journal.ts"),{compilerOptions:{module:ts.ModuleKind.ESNext}});
  const {groupJournalEvents}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
  const entries=groupJournalEvents([
    {id:3,created_at:"2026-12-12T07:22:12Z",kind:"thought",action:"OBSERVE",displayLabel:"Goal updated",content:"The goal is complete."},
    {id:2,created_at:"2026-12-12T07:20:13Z",kind:"thought",action:"OBSERVE",content:"The path is quiet."},
    {id:1,created_at:"2026-12-12T07:17:10Z",kind:"thought",action:"INTENTION_UPDATE",content:"New goal."},
  ]);
  assert.deepEqual(entries.map(e=>e.label),["Goal updated","OBSERVE","Goal updated"]);
  assert.equal(entries[0].narration,"The goal is complete.");
});

test("activity log shows a dated journal note without repeating the full entry",async()=>{
  const {outputText}=ts.transpileModule(read("../lib/world-journal.ts"),{compilerOptions:{module:ts.ModuleKind.ESNext}});
  const {groupJournalEvents}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
  const created_at="2026-12-12T10:52:09Z";
  const entries=[
    {id:4,created_at,kind:"thought",action:"WRITE_JOURNAL",content:"Full entry text."},
    {id:3,created_at,kind:"thought",action:"THINK",content:"A thought."},
    {id:2,created_at,kind:"thought",action:"OBSERVE",displayLabel:"Goal updated",content:"A new goal."},
    {id:1,created_at,kind:"tool",action:"TRAVEL_OK",content:"Arrived at the garden nook."},
  ];
  const grouped=groupJournalEvents(entries);
  assert.deepEqual(grouped[0],{id:4,created_at,label:"Journal",narration:null,
    outcome:"Nimo wrote in his journal.",movement:null});
  assert.deepEqual(grouped.slice(1).map(e=>e.label),["THINK","Goal updated","TRAVEL_OK"]);
  assert.equal(entries[0].content,"Full entry text.");
  assert.match(read("../app/world/world-journal-panel.tsx"),/groupJournalEvents\(visibleLog\)/);
});

test("activity log labels failed actions without losing the verified outcome",async()=>{
  const {outputText}=ts.transpileModule(read("../lib/world-journal.ts"),{compilerOptions:{module:ts.ModuleKind.ESNext}});
  const {groupJournalEvents}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
  const created_at="2026-12-15T06:24:13Z";
  const failed=[
    {id:3,created_at,kind:"system",action:"ERROR",content:"Nimo tried to travel, but that destination wasn’t available."},
    {id:2,created_at,kind:"thought",action:"ACT",content:"Trying to harvest."},
    {id:1,created_at,kind:"tool",action:"WRITE_ERROR",content:"Bag already full. Free a slot to harvest."},
  ];
  const entries=groupJournalEvents(failed);
  assert.equal(entries.length,2);
  assert.deepEqual(entries.map(e=>e.label),["Action failed","Action failed"]);
  assert.deepEqual(entries.map(e=>e.outcome),[failed[0].content,failed[2].content]);
});
