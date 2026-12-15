import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
const sqlite=await import("node:sqlite").catch(()=>null);

const source = readFileSync(new URL("../src/journal/events.ts", import.meta.url), "utf8");

test("public journal uses chronological index without changing visibility filters", () => {
  const publicEvents = source.slice(source.indexOf("async function publicEvents("), source.indexOf("/** On-demand journal pagination."));
  assert.match(publicEvents, /FROM events INDEXED BY events_latest/);
  assert.match(publicEvents, /ORDER BY id DESC LIMIT \?/);
  assert.match(publicEvents, /kind='world' AND action='ORACLE_WHISPER'/);
  assert.match(publicEvents, /action IS NULL OR action <> 'REQUEST'/);
  assert.doesNotMatch(publicEvents, /kind IN \('visitor','reply'\)/);
});

test("paginated journal keeps filters, date anchors and id cursor while using chronological index", () => {
  const page = source.slice(source.indexOf("async function journalPage("), source.length);
  assert.match(page, /journalIndex=since \? "events_public_activity_by_time" : "events_latest"/);
  assert.match(page, /created_at <= \?/);
  assert.match(page, /created_at >= \?/);
  assert.match(page, /id < \?/);
  assert.match(page, /ORDER BY id DESC LIMIT \?/);
  assert.match(page, /hasMore:rows\.results\.length>limit/);
  assert.match(page, /nextCursor:entries\.length\?entries\[entries\.length-1\]\.id:null/);
});

test("production journal seeks by time, filters private events, and preserves ID pagination", {skip:!sqlite}, async()=>{
  const tsSource=source;
  const compiled=ts.transpileModule(tsSource,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
  const {journalPage,publicEvents,events,journalDecisionFailure}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
  const db=new sqlite.DatabaseSync(":memory:");
  const plans=[];
  try {
    db.exec(`CREATE TABLE events(id INTEGER PRIMARY KEY,created_at TEXT NOT NULL,kind TEXT NOT NULL,content TEXT NOT NULL,action TEXT);
      CREATE INDEX events_latest ON events(id DESC);
      WITH RECURSIVE previous(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM previous WHERE i<15000)
      INSERT INTO events SELECT i,'2026-12-03T10:00:00.000Z','thought','Old visible',NULL FROM previous;
      WITH RECURSIVE recent(i) AS (SELECT 15001 UNION ALL SELECT i+1 FROM recent WHERE i<15070)
      INSERT INTO events SELECT i,'2026-12-04T21:15:00.000Z','thought','Recent',NULL FROM recent;
      INSERT INTO events VALUES (15071,'2026-12-04T21:20:00.000Z','visitor','Private',NULL);
      INSERT INTO events VALUES (15072,'2026-12-04T21:21:00.000Z','tool','Private request','REQUEST');
      INSERT INTO events VALUES (15073,'2026-12-04T22:30:00.000Z','thought','After cutoff',NULL);
      INSERT INTO events VALUES (15074,'2026-12-04T21:01:00.000Z','world','Oracle','ORACLE_WHISPER');`);
    const migration=readFileSync(new URL("../migrations/050_activity_failure_index.sql",import.meta.url),"utf8");
    db.exec(migration);
    db.exec(migration); // Deployment can safely repeat the index creation.
    const adapter={prepare:query=>({bind:(...args)=>({all:async()=>{
      plans.push(db.prepare("EXPLAIN QUERY PLAN "+query).all(...args).map(row=>row.detail).join(" "));
      return {results:db.prepare(query).all(...args)};
    }})})};
    const original="Decision failed: PRIVATE_PROVIDER_BODY";
    db.prepare("INSERT INTO events VALUES(15075,'2026-12-04T21:40:00.000Z','system',?,'ERROR')").run(
      journalDecisionFailure(original,{rejectionStage:"queue_first_step",attemptedAction:"travel_to_object",problem:"enum_mismatch",field:"objectId",offeredValueCount:19}));
    db.prepare("INSERT INTO events VALUES(15076,'2026-12-04T21:42:00.000Z','system',?,'ERROR')").run("Tick error: PRIVATE_STACK");
    const until="2026-12-04T22:00:00.000Z";
    const page=await journalPage(adapter,"1h",null,until);
    const second=await journalPage(adapter,"1h",page.nextCursor,until);
    assert.equal(page.events.length,60);
    assert.equal(page.events[0].id,15076); // Preserve the existing ID ordering.
    assert.equal(page.hasMore,true);
    const ids=[...page.events,...second.events].map(e=>e.id);
    assert.equal(ids.length,73);
    assert.equal(new Set(ids).size,73);
    assert.equal(second.hasMore,false);
    assert.ok(!ids.some(id=>[15071,15072,15073].includes(id)));
    assert.ok(plans.every(plan=>/SEARCH events USING INDEX events_public_activity_by_time.*created_at[><]/.test(plan)),plans.join("\n"));
    const all=await journalPage(adapter,"all",null,until);
    assert.equal(all.events[0].id,15076);
    const live=await publicEvents(adapter);
    assert.deepEqual(live.filter(e=>e.action==="ERROR"),all.events.filter(e=>e.action==="ERROR"));
    assert.equal(page.events[0].content,"Nimo’s turn was interrupted.");
    assert.equal(page.events[1].content,"Nimo tried to travel, but that destination wasn’t available.");
    assert.ok(!JSON.stringify([page,all,live]).includes("PRIVATE_"));
    assert.equal((await events(adapter,3)).find(e=>e.id===15075).content,original);
    assert.ok(plans.some(plan=>/events_latest/.test(plan)));
  } finally { db.close(); }
});
