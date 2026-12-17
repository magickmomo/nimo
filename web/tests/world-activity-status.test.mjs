import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const source=ts.transpileModule(read("../app/world/world-activity-status.ts"),{
  compilerOptions:{module:ts.ModuleKind.ESNext},
}).outputText;
const {worldActivityLabel}=await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const now=Date.parse("2026-12-07T08:15:13Z");
const lastTick="2026-12-07T08:15:08Z";
const event=(kind,action,created_at="2026-12-07T08:15:12Z")=>({kind,action,created_at,content:"Long prose must never appear."});

test("uses fixed short labels for actual selected thoughts and drawing outcomes",()=>{
  assert.equal(worldActivityLabel({events:[event("thought","THINK")],now,lastTick}),"Nimo is thinking");
  assert.equal(worldActivityLabel({events:[event("tool","SKETCH_DRAWN"),event("thought","THINK")],now,lastTick}),"Nimo is drawing");
  assert.equal(worldActivityLabel({events:[event("tool","EAT_OK")],now,lastTick}),"Nimo is eating");
});

test("keeps the last useful activity without calling it current",()=>{
  const events=[event("tool","WRITE_ERROR"),event("thought","THINK","2026-12-07T08:15:01Z")];
  assert.equal(worldActivityLabel({events,now,lastTick}),"Last seen: thinking");
  assert.equal(worldActivityLabel({events:[event("thought","THINK")],now:now+91_000,lastTick}),"Last seen: thinking");
  assert.equal(worldActivityLabel({events:[event("world","SKETCH_DRAWN")],now,lastTick}),"Nimo is taking a moment");
  assert.equal(worldActivityLabel({events:[event("tool","TRAVEL_OK"),event("thought","THINK")],now,lastTick}),"Last action: travel");
  assert.equal(worldActivityLabel({events:[event("tool","TRAVEL_START"),event("tool","EAT_OK")],now:now+100_000,lastTick}),"Last seen: eating");
});

test("offline, sleeping, and paused states take priority",()=>{
  const view={events:[event("thought","THINK")],now,lastTick};
  assert.equal(worldActivityLabel({...view,paused:true}),"Nimo is paused");
  assert.equal(worldActivityLabel({...view,paused:true,asleep:true}),"Nimo is sleeping");
  assert.equal(worldActivityLabel({...view,paused:true,asleep:true,offline:true}),"Last seen: thinking");
  assert.equal(worldActivityLabel({...view,events:[],offline:true}),"Live activity unavailable");
});

test("map floats one public status within the viewport without blocking controls",()=>{
  const stage=read("../app/world/world-stage.tsx");
  const map=read("../app/world/isometric-world.tsx");
  const css=read("../app/world/world.css");
  assert.match(stage,/activityLabel=worldActivityLabel/);
  assert.doesNotMatch(stage,/actionTrace/);
  const pill=read("../app/world/garden-activity-pill.tsx");
  assert.match(stage,/renderActivity=\{moving=><GardenActivityPill/);
  assert.match(map,/nimo-map-status-stack[\s\S]+?renderActivity\?\.\(moving&&!sleeping\)[\s\S]+?nimo-map-actions/);
  assert.match(pill,/role="status"[^>]*>\{label\}/);
  assert.match(pill,/<button className="nimo-activity-pill"[^>]*aria-expanded=\{open\}/);
  assert.match(pill,/<section [^>]*aria-label="Garden highlight" hidden=\{!open\}/);
  assert.match(pill,/nimo-activity-dot" aria-hidden="true"/);
  assert.match(stage,/moving\?"Nimo is walking":activityLabel/);
  assert.doesNotMatch(map,/nimo-action-stack|Latest action/);
  assert.match(css,/\.nimo-map-status-stack\{[^}]*position:absolute[^}]*left:50%/);
  assert.match(css,/\.nimo-activity-pill\{[^}]*border-radius:999px[^}]*pointer-events:none/);
  assert.match(css,/\.nimo-activity-pill\[data-live="true"\] \.nimo-activity-dot\{[^}]*animation:nimo-activity-glow/);
  assert.match(css,/prefers-reduced-motion:reduce\)\{\s*\.nimo-activity-pill[^}]*animation:none/);
});

test("session gates only tile diagnostics; map controls and coins stay public",()=>{
  const page=read("../app/world/page.tsx");
  const stage=read("../app/world/world-stage.tsx");
  const map=read("../app/world/isometric-world.tsx");
  assert.match(page,/<WorldStage data=\{data\} isOwner=\{isOwner\}/);
  assert.match(stage,/showMapDiagnostics=\{isOwner\}/);
  assert.match(map,/\{showMapDiagnostics&&<div className="nimo-map-footer">/);
  assert.match(map,/showMapDiagnostics && inspected.length/);
  assert.match(map,/three.active&&three.status!=="ready"&&<div className="nimo-renderer-choice">/);
  assert.match(stage,/world-map-hud[\s\S]+?world-floating-meters[\s\S]+?<\/section>\s*<div className="nimo-coin-counter"/);
});

test("a long timed rest stays current, distinct from sleeping or an old action",()=>{
 const view={events:[event("tool","RESTED")],now:now+5*60000,lastTick,activeRest:{atNook:true}};
 assert.equal(worldActivityLabel(view),"Nimo is resting on the bench");
 assert.equal(worldActivityLabel({...view,activeRest:{atNook:false}}),"Nimo is resting");
 assert.equal(worldActivityLabel({...view,asleep:true}),"Nimo is sleeping");
 assert.equal(worldActivityLabel({...view,offline:true}),"Last seen: resting");
});
