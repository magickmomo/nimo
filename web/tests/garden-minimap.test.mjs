import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {dirname,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {test} from "node:test";
import ts from "typescript";

const modules=new Map();
const nodeRequire=createRequire(import.meta.url);
function load(path){
  if(modules.has(path))return modules.get(path);
  const module={exports:{}};
  modules.set(path,module.exports);
  const {outputText}=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}});
  new Function("require","module","exports",outputText)(
    name=>{
      if(name.endsWith(".css"))return {};
      if(!name.startsWith("."))return nodeRequire(name);
      const target=resolve(dirname(path),name);
      return load(existsSync(target+".ts")?target+".ts":target+".tsx");
    },module,module.exports);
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
    ["Allotment 4 · Turnip · ready","Wildflower Patch · 0 blooms","Discovery Marker","Nimo"]);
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

const {gardenObjectName,gardenObjectTitle}=load(fromHere("../app/world/garden-object-names.ts"));
test("canonical object titles stay fixed when Nimo relabels an object",()=>{
  const store=WORLD_OBJECTS.find(o=>o.kind==="store");
  assert.deepEqual(gardenObjectTitle(store,"produce buyer"),{name:"General Store",nimoLabel:"produce buyer"});
  assert.deepEqual(gardenObjectTitle(store,"new shopkeeper"),{name:"General Store",nimoLabel:"new shopkeeper"});
  assert.deepEqual(gardenObjectTitle(store,"  "),{name:"General Store",nimoLabel:null});
  assert.deepEqual(gardenObjectTitle(store,"general store"),{name:"General Store",nimoLabel:null});
  const tree=WORLD_OBJECTS.find(o=>o.id==="tree_004");
  assert.deepEqual(gardenObjectTitle(tree,"reliable amber tree"),{name:"Fruit Tree 4",nimoLabel:"reliable amber tree"});
  assert.equal(new Set(WORLD_OBJECTS.map(gardenObjectName)).size,WORLD_OBJECTS.length);
  const tiles=gardenMinimapTiles(source);
  assert.ok(feature(tiles,store.x,store.y).some(f=>f.label==="General Store"));

});

test("rendered object card puts the world title above Nimo’s label in every view",()=>{
  const Card=load(fromHere("../app/world/world-object-card.tsx")).default;
  const render=(label,view="card",id="store_001")=>renderToStaticMarkup(React.createElement(Card,{
    data:{world:{state:{}},events:[],objects:[{id,label,note:"His private interpretation",observations:[]}]},
    selection:{id,view},onView:()=>{},onClose:()=>{},isOwner:false,
  }));
  for(const view of ["card","menu","inspect","stock","options"]){
    const html=render("produce buyer",view);
    assert.match(html,/<h2>General Store<\/h2><p class="garden-object-personal-label"><span>Nimo’s label:<\/span> produce buyer<\/p>/);
    assert.match(html,/aria-label="General Store field guide"/);
  }
  assert.doesNotMatch(render(""),/garden-object-personal-label/);
  assert.match(render("reliable amber tree","fruit","tree_004"),/<h2>Fruit Tree 4<\/h2>/);
  assert.match(render("quiet bench","card","garden_nook_001"),/<h2>Garden Nook<\/h2>/);
});

test("expanded render shows both parcels, persisted features and Nimo in the acquired square",()=>{
 const Expanded=load(fromHere("../app/world/expanded-garden.tsx")).default;
 const {parcelObjects,parcelOrigin}=load(fromHere("../../shared/world-model/land-parcels.ts"));
 for(const direction of ["east","south"]){
  const objects=parcelObjects(direction),origin=parcelOrigin(direction);
  const plots=objects.filter(o=>o.kind==="plot").map(o=>({...o,stage:"growing"}));
  const markup=renderToStaticMarkup(React.createElement(Expanded,{data:{land:[{direction,terrain:"grass",acquired_at:"2026-12-26",objects}],position:{x:origin.x,y:origin.y},garden:{plots},wildflowers:{patches:[{id:"wildflowers_land_"+direction,x:origin.x+3,y:origin.y+3,blooms:3}]}},onReady:()=>{}}));
  assert.equal((markup.match(/<rect /g)||[]).length,512);
  assert.match(markup,/512 owned tiles/);
  assert.match(markup,new RegExp("land_"+direction+"_plot_2"));
  assert.match(markup,/growing/);
  assert.match(markup,/wildflowers_land_/);
  assert.match(markup,/<title>Nimo<\/title>/);
 }
});
