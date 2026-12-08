import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const book=await importTypeScript(new URL("../src/sketchbook.ts",import.meta.url));
const {artworkPng}=await importTypeScript(new URL("../src/artwork-inspection.ts",import.meta.url));
const pencil={points:[[8,8],[45,62]],color:"#ffffff",width:3};
const curve={shape:"curve",points:[[0,0],[120,160],[240,0]],color:"#2244AA",width:12,media:"brush"};

test("the paper migration preserves existing drawings and rejects unsafe colours",()=>{
 const sqlite=new DatabaseSync(":memory:");
 sqlite.exec("CREATE TABLE world_revision_history(source_table TEXT,source_key TEXT,operation TEXT,payload_json TEXT)");
 for(const name of ["017_sketchbook.sql","044_sketch_media.sql"]){
  if(name.startsWith("044")){
   sqlite.exec("INSERT INTO nimo_sketches(title,intention) VALUES('Old','Retain this')");
  }
  sqlite.exec(readFileSync(new URL("../migrations/"+name,import.meta.url),"utf8"));
 }
 const row=sqlite.prepare("SELECT title,paper_color,strokes_json FROM nimo_sketches").get();
 assert.equal(row.title,"Old");
 assert.equal(row.paper_color,"#faf5e9");
 assert.equal(row.strokes_json,"[]");
 assert.throws(()=>sqlite.prepare("UPDATE nimo_sketches SET paper_color=?").run("#ff00GG"),/CHECK/);
});

test("a brush curve normalizes into a bounded polyline and survives repeated validation",()=>{
 const [brush]=book.validateStrokes([curve]);
 assert.equal(brush.points.length,13);
 assert.deepEqual(brush.points[0],[0,0]);
 assert.deepEqual(brush.points[6],[120,80]);
 assert.deepEqual(brush.points[12],[240,0]);
 assert.equal(brush.color,"#2244aa");
 assert.equal(brush.opacity,.58);
 assert.deepEqual(book.validateStrokes([brush]),[brush]);
 assert.deepEqual(book.validateStrokes([pencil]),[pencil]);
 for(const candidate of [{...curve,width:17},{...curve,points:[[0,0],[240,181],[200,90]]},
  {...curve,points:[[0,0],[100,100]]},{...curve,media:"upload"},{...curve,shape:"raw svg"}]){
  assert.throws(()=>book.validateStrokes([candidate]));
 }
});

test("the active page can be reviewed and revised; a finished one cannot be edited",async()=>{
 const {DB,sqlite}=isolatedWorld();
 sqlite.exec("INSERT INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,'2026-12-08','test')");
 await assert.rejects(book.beginSketch(DB,"Colour study","Practice",'<svg>'),/Paper colour/);
 await book.beginSketch(DB,"Blue dusk","Try space and colour","#ccdDEE");
 assert.match(await book.reviewSketch(DB,1),/#ccddee: blank/);
 await assert.rejects(book.undoSketchStroke(DB,1),/empty/);
 await book.drawStrokes(DB,1,[pencil,curve]);
 assert.match(await book.reviewSketch(DB,1),/1 pencil, 1 brush/);
 await book.setSketchPaper(DB,1,"#122233");
 const {active}=await book.sketchbookSnapshot(DB,true);
 assert.equal(active.paper_color,"#122233");
 assert.equal(active.strokes[1].opacity,.58);
 assert.equal(active.strokes.length,2);
 assert.match(await book.undoSketchStroke(DB,1),/last brush.*1 remaining/);
 assert.deepEqual((await book.sketchbookSnapshot(DB,true)).active.strokes,[pencil]);
 await book.closeSketch(DB,1,"finished");
 await assert.rejects(book.setSketchPaper(DB,1,"#000000"),/not active/);
 await assert.rejects(book.undoSketchStroke(DB,1),/not active/);
 assert.equal((await book.sketchbookPage(DB,"finished")).drawings[0].paper_color,"#122233");
 const revision=sqlite.prepare("SELECT payload_json FROM world_revision_history WHERE source_table='nimo_sketches' AND source_key='1' ORDER BY id DESC LIMIT 1").get();
 assert.equal(JSON.parse(revision.payload_json).paper_color,"#122233");
});

test("rendered brush coverage blends once against the selected paper",async()=>{
 const png=await artworkPng([{points:[[10,10],[80,10],[10,10]],color:"#ffffff",width:12,media:"brush",opacity:.58}],"#0000ff");
 let idat;
 for(let i=8;i<png.length;){
  const length=new DataView(png.buffer,png.byteOffset+i,4).getUint32(0);
  if(new TextDecoder().decode(png.slice(i+4,i+8))==="IDAT")idat=png.slice(i+8,i+8+length);
  i+=length+12;
 }
 const raw=new Uint8Array(await new Response(new Blob([idat]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
 const pixel=(x,y)=>[...raw.slice(y*961+1+x*4,y*961+1+x*4+4)];
 assert.deepEqual(pixel(20,10),[148,148,255,255]);
 assert.deepEqual(pixel(20,50),[0,0,255,255]);
});
