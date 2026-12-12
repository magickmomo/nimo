import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const compiled=ts.transpileModule(read("../lib/live-journal.ts"),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {DEFAULT_JOURNAL_WINDOW,journalActivityInWindow,mergeJournalActivity,journalFeedMissedEvents}=await import(
  "data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
const now=Date.parse("2026-12-12T16:00:00Z");
const event=(id,h=0)=>({id,created_at:new Date(now-h*3600_000).toISOString(),kind:"tool",action:"TRAVEL_OK",content:"Arrived."});
const ids=events=>events.map(e=>e.id);

test("Most recent displays actions from before the time windows",()=>{
  const events=[event(3,2),event(2,8),event(1,25)];
  assert.deepEqual(ids(journalActivityInWindow(events,DEFAULT_JOURNAL_WINDOW,now)),[3,2,1]);
  assert.deepEqual(ids(journalActivityInWindow(events,"1h",now)),[]);
  assert.deepEqual(ids(journalActivityInWindow(events,"6h",now)),[3]);
  assert.deepEqual(ids(journalActivityInWindow(events,"24h",now)),[3,2]);
  assert.deepEqual(ids(journalActivityInWindow([event(4)],"1h",now+3600_001)),[]);
});

test("successive live updates prepend without duplicates or dropping loaded history",()=>{
  let live=mergeJournalActivity([], [event(62),event(61)]);
  live=mergeJournalActivity(live, [event(63),event(62)]);
  const history=[event(61),event(60,2),event(12,27)];
  assert.deepEqual(ids(mergeJournalActivity(history,live)),[63,62,61,60,12]);
});

test("only a full disjoint live slice needs a catch-up fetch",()=>{
  const slice=Array.from({length:24},(_,i)=>event(100-i));
  assert.equal(journalFeedMissedEvents([event(76)],slice),true);
  assert.equal(journalFeedMissedEvents([event(77)],slice),false);
  assert.equal(journalFeedMissedEvents([],slice),false);
  assert.equal(journalFeedMissedEvents([event(76)],[event(100)]),false);
});

test("the dashboard connects its existing public live events to the activity log",()=>{
  const page=read("../app/world/page.tsx");
  const panel=read("../app/world/world-journal-panel.tsx");
  assert.match(page,/useWorldJournal\(isOwner,data\?\.offline\?undefined:data\?\.events\)/);
  assert.match(panel,/useState<JournalWindow>\(DEFAULT_JOURNAL_WINDOW\)/);
  assert.match(panel,/<option value="all">Most recent<\/option>/);
  assert.match(panel,/setLiveTail\(current=>mergeJournalActivity\(current,liveEvents\)\)/);
  assert.doesNotMatch(panel,/20000/);
});
