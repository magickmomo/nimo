import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript} from "./import-typescript.mjs";
import {isolatedWorld} from "../scripts/isolated-world.mjs";

const {validateStrokes,beginSketch,drawStrokes,reviewSketch,undoSketchStroke,setSketchPaper,sketchbookSnapshot,closeSketch}=await importTypeScript(new URL("../src/sketchbook.ts",import.meta.url));
const {prepareDrawingStrokes}=await importTypeScript(new URL("../src/decision/drawing-strokes.ts",import.meta.url));
const {artworkPixels}=await importTypeScript(new URL("../src/artwork-inspection.ts",import.meta.url));
const {spatialSummary}=await importTypeScript(new URL("../src/decision/drawing-feedback.ts",import.meta.url));
const {packGalleryInk,unpackGalleryInk,MAX_GALLERY_INK_LENGTH}=await importTypeScript(new URL("../../shared/world-model/gallery-wall.ts",import.meta.url));
const polygon={media:"pencil",color:"#ff0000",width:1,opacity:1,geometry:{shape:"polygon",points:[[0,0],[100,0],[100,100],[0,100]]}};
const ellipse={media:"brush",color:"#0000ff",width:1,opacity:.5,geometry:{shape:"ellipse",points:[[20,20],[80,80]]}};
const eraser={media:"eraser",color:"#000000",width:20,opacity:null,geometry:{shape:"line",points:[[45,50],[55,50]]}};
const pencil={media:"pencil",color:"#00ff00",width:4,opacity:.25,geometry:{shape:"line",points:[[0,140],[40,140]]}};
const marks=prepareDrawingStrokes([polygon,ellipse,eraser,pencil]).strokes;
const rgb=(pixels,x,y)=>Array.from(pixels.slice((y*240+x)*4,(y*240+x)*4+3));

test("filled geometry, opacity and erasing normalize without silently losing properties",()=>{
 assert.deepEqual(marks.map(m=>[m.shape,m.media,m.opacity]),[["polygon",undefined,1],["ellipse","brush",.5],[undefined,"eraser",undefined],[undefined,undefined,.25]]);
 assert.deepEqual(validateStrokes(marks),marks);
 for(const bad of [
  {...polygon,geometry:{shape:"polygon",points:[[0,0],[9,9]]}},
  {...ellipse,geometry:{shape:"ellipse",points:[[10,10],[10,20]]}},
  {...ellipse,opacity:1.1},{...ellipse,opacity:"0.5"},
  {...eraser,width:33},{...polygon,media:"eraser"},
 ])assert.throws(()=>prepareDrawingStrokes([bad]));
});
test("real compositing, paper-aware erasing, spatial coverage and gallery encoding agree",()=>{
 const paper="#ffffff",pixels=artworkPixels(marks,paper);
 assert.deepEqual(rgb(pixels,5,5),[255,0,0]);
 assert.deepEqual(rgb(pixels,50,30),[128,0,128]);
 assert.deepEqual(rgb(pixels,50,50),[255,255,255]);
 assert.deepEqual(rgb(pixels,20,140),[191,255,191]);
 assert.deepEqual(rgb(artworkPixels(marks,"#abcdef"),50,50),[171,205,239]);
 assert.ok(spatialSummary(marks,paper).coveragePct<spatialSummary(marks.slice(0,2),paper).coveragePct);
 const ink=packGalleryInk(marks),decoded=unpackGalleryInk(ink);
 assert.equal(decoded[0].shape,"polygon");assert.equal(decoded[1].shape,"ellipse");assert.equal(decoded[2].media,"eraser");assert.equal(decoded[2].width,20);
 // The gallery codec historically omits brush medium; filled geometry ignores width.
 assert.deepEqual(artworkPixels(decoded,paper),pixels);
 assert.ok(ink.length<=MAX_GALLERY_INK_LENGTH);
});
test("new marks persist, review and undo correctly without editing a completed work",async()=>{
 const {DB,sqlite}=isolatedWorld();
 try{
  sqlite.exec("INSERT INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,'2026-12-08','test')");
  await beginSketch(DB,"Layered study","Explore colours");
  assert.match(await drawStrokes(DB,1,marks),/Added 4 drawing marks to sketch #1; total 4/);
  assert.match(await reviewSketch(DB,1),/2 filled shapes, 1 eraser/);
  assert.deepEqual((await sketchbookSnapshot(DB,true)).active.strokes,marks);
  await undoSketchStroke(DB,1);await undoSketchStroke(DB,1);
  assert.deepEqual((await sketchbookSnapshot(DB,true)).active.strokes,marks.slice(0,2));
  await setSketchPaper(DB,1,"#123456");await closeSketch(DB,1,"finished");
  await assert.rejects(drawStrokes(DB,1,[marks[0]]),/not active/);
 }finally{sqlite.close();}
});
