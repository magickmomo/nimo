import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";

const source=readFileSync(new URL("../app/world/garden-highlight.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {findGardenHighlight,highlightIsToday,previousGardenVisit}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
const event=(action,content,at,kind="tool")=>({action,content,created_at:at,kind});
const now=Date.parse("2026-12-08T14:00:00Z");
const harvest=event("HARVEST_CROP_OK","HARVEST_CROP OK: Harvested one turnip from plot_001","2026-12-08T12:20:00Z");

test("pick the latest verified milestone from unordered and overlapping public sources",()=>{
  const sketch=event("SKETCH_FINISHED","Finished drawing #9","2026-12-08T11:00:00Z");
  const latest=findGardenHighlight([sketch,harvest,sketch],now,Date.parse("2026-12-08T12:00:00Z"));
  assert.deepEqual(latest,{text:"Nimo harvested a turnip.",at:Date.parse(harvest.created_at),newSinceVisit:true});
  assert.equal(findGardenHighlight([harvest],now,now).newSinceVisit,false);
  assert.equal(findGardenHighlight([harvest],now,null).newSinceVisit,false);
});

test("ignore abandoned sketches, private events, proposals, failures and ordinary travel",()=>{
  const bogus=[
    event("SKETCH_FINISHED","Abandoned sketch #2","2026-12-08T13:00:00Z"),
    event("HARVEST_CROP_OK",harvest.content,"2026-12-08T13:00:00Z","request"),
    event("DISCOVERY_MARKER_PROPOSED","private","2026-12-08T13:00:00Z"),
    event("WRITE_ERROR","private","2026-12-08T13:00:00Z"),
    event("TRAVEL_OK","arrived","2026-12-08T13:00:00Z")
  ];
  assert.equal(findGardenHighlight(bogus,now,null),null);
  assert.equal(findGardenHighlight([...bogus,harvest],now,null,"2026-12-08T12:45:00Z").text,
    "A new discovery marker appeared in the garden.");
});

test("dates use London time; keep recent days and reject stale, malformed or future outcomes",()=>{
  const summerNow=Date.parse("2026-07-03T00:10:00+01:00");
  const old=event("SKETCH_FINISHED","Finished drawing #1","2026-07-02T22:59:59Z");
  const today=event("SKETCH_FINISHED","Finished drawing #2","2026-07-02T23:00:01Z");
  const future=event("SKETCH_FINISHED","Finished drawing #3","2026-07-02T23:30:00Z");
  assert.equal(findGardenHighlight([old,future],summerNow,null).at,Date.parse(old.created_at));
  assert.equal(highlightIsToday(Date.parse(old.created_at),summerNow),false);
  assert.equal(highlightIsToday(Date.parse(today.created_at),summerNow),true);
  assert.equal(findGardenHighlight([event("SKETCH_FINISHED","Finished drawing #4","2026-06-01T00:00:00Z")],summerNow,null),null);
  assert.equal(findGardenHighlight([old,today],summerNow,null).at,Date.parse(today.created_at));
  assert.equal(findGardenHighlight([event("SKETCH_FINISHED","Finished drawing #4","oops")],summerNow,null),null);
  assert.equal(previousGardenVisit(String(now-5),now),now-5);
  for(const stale of [null,"no","0",String(now+5)])assert.equal(previousGardenVisit(stale,now),null);
});

test("a new public gallery display supersedes a finished drawing without surfacing private drafts",()=>{
  const finished=event("SKETCH_FINISHED","finished","2026-12-07T17:00:00Z");
  const first=event("GALLERY_ARTWORK_HUNG","Hung finished drawing #301 on the gallery wall.","2026-12-08T06:03:20Z");
  const swap=event("GALLERY_ARTWORK_HUNG","","2026-12-08T06:03:53Z");
  const privateDraft=event("CODE_DRAFT_CREATED","private draft","2026-12-08T10:00:00Z");
  const latest=findGardenHighlight([swap,finished,privateDraft,first],now,Date.parse(first.created_at));
  assert.deepEqual(latest,{text:"Nimo hung a drawing in the gallery.",at:Date.parse(swap.created_at),newSinceVisit:true});
  assert.equal(highlightIsToday(latest.at,now),true);
});
