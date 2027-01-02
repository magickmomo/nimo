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
const {meadowEdgeCoverage,meadowEdgeDistance,meadowBackdrop,meadowOutline}=await load("../app/world/three-meadow-edge.ts",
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

test("meadow stops at the playable boundary and never extends bright grass onto locked terrain",()=>{
  assert.equal(meadowEdgeCoverage(7.5,7.5),1);
  assert.equal(meadowEdgeCoverage(-3,7.5),0);
  assert.equal(meadowEdgeCoverage(-.51,7.5),0);
  assert.equal(meadowEdgeCoverage(15.51,7.5),0);
  assert.ok(meadowEdgeCoverage(-.25,7.5)>0);
  assert.equal(meadowEdgeDistance(-.5,7.5),0);
  assert.equal(meadowEdgeDistance(7.5,15.5),0);
  const map={halfTileWidth:29,halfTileHeight:16,originX:484,originY:80,width:968,height:632};
  assert.equal(meadowOutline(map),"484.00,64.00 948.00,320.00 484.00,576.00 20.00,320.00");
  assert.match(meadowBackdrop(map),/fill="url\(#three-meadow-floor\)"/);
});

const {lockedTerrainStyle,LOCKED_GRASS_COLOR}=await load("../app/world/locked-terrain.ts");
test("locked grass repeats at any camera position and scales with zoom",()=>{
  const a=lockedTerrainStyle(-300,120,.5);
  const b=lockedTerrainStyle(100,-50,2);
  assert.equal(a.backgroundColor,LOCKED_GRASS_COLOR);
  assert.equal(a.backgroundRepeat,"repeat");
  assert.equal(a.backgroundSize,"116px 64px");
  assert.equal(a.backgroundPosition,"150px -60px");
  assert.equal(b.backgroundSize,"464px 256px");
  assert.equal(b.backgroundPosition,"-200px 100px");
  assert.equal(a.backgroundImage,b.backgroundImage);
  assert.match(decodeURIComponent(a.backgroundImage),/<svg.*<path/);
});

const {lockedGrassLayout,GRASS_CHUNK_SIZE}=await load("../app/world/locked-grass-layout.ts");
test("locked 3D grass uses world-aligned chunks and bounded blade counts",()=>{
  const map={halfTileWidth:29,halfTileHeight:16,originX:484,originY:80,width:968,height:632};
  for(const compact of [false,true]){
    for(const view of [
      {x:484,y:80,width:400,height:280},
      {x:484,y:320,width:2000,height:1100},
      {x:20,y:320,width:2800,height:1400}
    ]){
      const a=lockedGrassLayout(map,view,16,compact);
      assert.ok(a.chunks.length>0);
      assert.equal(a.chunks.length,new Set(a.chunks.map(c=>c.key)).size);
      assert.ok(a.chunks.every(c=>c.x<-.5||c.z<-.5||c.x>=15.5||c.z>=15.5));
      assert.ok(a.chunks.length*GRASS_CHUNK_SIZE**2*a.density<=a.maxBlades);
      assert.deepEqual(a,lockedGrassLayout(map,view,16,compact));
    }
  }
  const near=lockedGrassLayout(map,{x:484,y:86,width:200,height:160},16,false);
  const far=lockedGrassLayout(map,{x:484,y:320,width:2000,height:1100},16,false);
  assert.ok(near.density>far.density);
  assert.equal(lockedTerrainStyle(0,0,1,true).backgroundImage,"none");
});

const {LOCKED_TERRAIN_PALETTES,DEFAULT_LOCKED_PALETTE,lockedTerrainPalette}=await load("../app/world/locked-terrain.ts");
test("all palette options use their own ground and blade colours",()=>{
  const ids=Object.keys(LOCKED_TERRAIN_PALETTES);
  assert.equal(ids.length,12);
  assert.equal(lockedTerrainPalette("invalid"),DEFAULT_LOCKED_PALETTE);
  assert.equal(DEFAULT_LOCKED_PALETTE,"night");
  assert.equal(new Set(ids.map(id=>lockedTerrainStyle(0,0,1,true,id).backgroundColor)).size,ids.length);
  assert.equal(new Set(ids.map(id=>lockedTerrainStyle(0,0,1,false,id).backgroundImage)).size,ids.length);
  for(const id of ids)assert.equal(lockedTerrainPalette(id),id);
});
