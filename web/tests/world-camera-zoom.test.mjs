import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";

async function load(path,replace){
  const source=readFileSync(new URL(path,import.meta.url),"utf8");
  const compiled=ts.transpileModule(replace?replace(source):source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
  return import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
}
const {nextZoom,pinchCenter,THREE_OPENING_ZOOM}=await load("../app/world/world-camera-zoom.ts");
const {meadowEdgeCoverage,meadowEdgeDistance,meadowBackdrop}=await load("../app/world/three-meadow-edge.ts",
  source=>source.replace('import {WORLD_SIZE} from "../../lib/world-map";','const WORLD_SIZE=16;'));

test("zoom buttons bracket any pinch zoom, including the closer 3D opening",()=>{
  const stops=[.55,.7,.85,1,1.25,1.55,5];
  assert.ok(THREE_OPENING_ZOOM>1 && THREE_OPENING_ZOOM<1.25);
  assert.equal(nextZoom(stops,THREE_OPENING_ZOOM,1),1.25);
  assert.equal(nextZoom(stops,THREE_OPENING_ZOOM,-1),1);
  assert.equal(nextZoom(stops,1.25,1),1.55);
  assert.equal(nextZoom(stops,5,1),5);
  assert.equal(nextZoom(stops,.55,-1),.55);
});

test("pinch keeps the same world point under the moving gesture midpoint",()=>{
  const center=480,oldOffset=70,newOffset=94,oldScale=.5,newScale=.82;
  const next=pinchCenter(center,oldOffset,newOffset,oldScale,newScale);
  assert.ok(Math.abs((center+oldOffset/oldScale)-(next+newOffset/newScale))<1e-10);
});

test("meadow blends across the old tile boundary without an abrupt coverage step",()=>{
  assert.equal(meadowEdgeCoverage(7.5,7.5),1);
  assert.equal(meadowEdgeCoverage(-3,7.5),0);
  assert.ok(Math.abs(meadowEdgeCoverage(-.51,7.5)-meadowEdgeCoverage(-.49,7.5))<.03);
  assert.ok(meadowEdgeDistance(-1,7.5)<meadowEdgeDistance(-1,-1),"corners are softer than straight sides");
  const markup=meadowBackdrop({halfTileWidth:29,halfTileHeight:16,originX:484,originY:80,width:968,height:632});
  assert.match(markup,/feGaussianBlur/);
  assert.equal(markup.match(/<polygon /g)?.length,2);
});
