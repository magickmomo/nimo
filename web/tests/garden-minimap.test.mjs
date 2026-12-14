import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {test} from "node:test";
import ts from "typescript";

const modules=new Map();
function load(path){
  if(modules.has(path))return modules.get(path);
  const module={exports:{}};
  modules.set(path,module.exports);
  const {outputText}=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}});
  new Function("require","module","exports",outputText)(
    name=>load(resolve(dirname(path),name+".ts")),module,module.exports);
  return module.exports;
}
const fromHere=p=>fileURLToPath(new URL(p,import.meta.url));
const {gardenMinimapTiles,minimapKeyTarget}=load(fromHere("../app/world/garden-minimap-model.ts"));
const {WORLD_OBJECTS,WORLD_SIZE,objectAt}=load(fromHere("../../shared/world-model/world-map.ts"));
const feature=(tiles,x,y)=>tiles[y*WORLD_SIZE+x].features;
const source={objects:WORLD_OBJECTS,plots:[],fruitTrees:[],flowers:[],shopModel:false};

test("minimap lists the full shared grid and includes all multi-tile objects",()=>{
  const tiles=gardenMinimapTiles(source);
  assert.equal(tiles.length,256);
  for(const {x,y,features} of tiles){
    assert.equal(features[0]?.kind,objectAt({x,y})?.kind,`tile ${x},${y}`);
  }
  assert.equal(tiles.filter(t=>t.features.some(f=>f.kind==="oracle")).length,4);
  assert.equal(tiles.filter(t=>t.features.some(f=>f.kind==="garden_nook")).length,2);
  assert.equal(tiles.filter(t=>t.features.some(f=>f.kind==="plot")).length,4);
});

test("live plots, flowers, marker and Nimo are layered without hiding a feature",()=>{
  const plots=[{id:"plot_004",x:12,y:12,stage:"ready",crop:"turnip"}];
  const objects=WORLD_OBJECTS.filter(o=>o.kind!=="plot").concat(plots.map(p=>({...p,kind:"plot"})));
  const tiles=gardenMinimapTiles({...source,objects,plots,flowers:[{x:12,y:12,blooms:0}],
    marker:{x:12,y:12},nimo:{x:11.8,y:12}});
  assert.deepEqual(feature(tiles,12,12).map(f=>f.label),
    ["Turnip allotment · ready","Wildflower patch · 0 blooms","Discovery marker","Nimo"]);
  assert.equal(feature(tiles,11,11).length,0);
});

test("3D shop coverage is visibly separate from the underlying map layout",()=>{
  const tiles=gardenMinimapTiles({...source,shopModel:true});
  assert.equal(tiles.filter(t=>t.features.some(f=>f.kind==="shop-cover")).length,14);
  assert.equal(feature(tiles,11,4)[0].kind,"store");
  assert.equal(feature(tiles,15,2)[0].kind,"shop-cover");
  assert.equal(objectAt({x:15,y:2}),undefined);
});

test("arrow keys follow grid axes and don't wrap between rows",()=>{
  assert.deepEqual(minimapKeyTarget({x:0,y:0},"ArrowLeft"),{x:0,y:0});
  assert.deepEqual(minimapKeyTarget({x:15,y:2},"ArrowRight"),{x:15,y:2});
  assert.deepEqual(minimapKeyTarget({x:6,y:5},"ArrowDown"),{x:6,y:6});
  assert.deepEqual(minimapKeyTarget({x:6,y:5},"ArrowUp"),{x:6,y:4});
  assert.equal(minimapKeyTarget({x:6,y:5},"Enter"),null);
});
