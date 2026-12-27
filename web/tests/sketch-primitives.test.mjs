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
const {SketchCanvas}=load(fromHere("../app/artworks/sketch-canvas.tsx"));
const {GalleryWallSprite}=load(fromHere("../app/world/gallery-wall-view.tsx"));
const {packGalleryInk}=load(fromHere("../../shared/world-model/gallery-wall.ts"));
const drawing={title:"Test",paper_color:"#aabbcc",strokes:[
  {points:[[0,0],[100,0],[100,100]],shape:"polygon",color:"#ff0000",width:1,opacity:.5},
  {points:[[10,20],[50,60]],shape:"ellipse",color:"#0000ff",width:1},
  {points:[[20,20],[30,30]],media:"eraser",color:"#000000",width:20},
  {points:[[10,10],[20,20]],color:"#112233",width:3},
]};
test("the artwork and packed gallery render filled shapes and paper-colour erasing in order",()=>{
 const views=[renderToStaticMarkup(React.createElement(SketchCanvas,{drawing})),
  renderToStaticMarkup(React.createElement(GalleryWallSprite,{art:{id:1,title:drawing.title,paper_color:drawing.paper_color,ink:packGalleryInk(drawing.strokes)}}))];
 for(const html of views){
  assert.match(html,/<polygon [^>]*fill="#ff0000"[^>]*fill-opacity="0.5"[^>]*fill-rule="evenodd"/);
  assert.match(html,/<ellipse cx="30" cy="40" rx="20" ry="20" fill="#0000ff"/);
  assert.match(html,/<polyline [^>]*stroke="#aabbcc" stroke-width="20"/);
  assert.match(html,/<polyline [^>]*stroke="#112233" stroke-width="3"/);
  assert.ok(html.indexOf("<polygon ")<html.indexOf('<ellipse cx="30"'));
 }
});
