import assert from "node:assert/strict";
import test from "node:test";
import {importTypeScript} from "./import-typescript.mjs";
import {isolatedWorld} from "../scripts/isolated-world.mjs";

const {setGalleryArtwork,listGalleryChoices,galleryWallSnapshot}=await importTypeScript(new URL("../src/gallery-wall.ts",import.meta.url));
const {packGalleryInk,unpackGalleryInk,MAX_GALLERY_INK_LENGTH,GALLERY_WALL,isByGalleryWall}=await importTypeScript(new URL("../../shared/world-model/gallery-wall.ts",import.meta.url));
const {WORLD_OBJECTS,isWalkable,shortestPath}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const beside={x:GALLERY_WALL.x,y:GALLERY_WALL.y+1};
const strokes=[{points:[[0,180],[240,10],[60,2]],color:"#012345",width:11,opacity:.58}];

function setup(withWall=true){
  const {DB,sqlite}=isolatedWorld();
  if(!withWall)sqlite.exec("DROP TABLE nimo_gallery_wall");
  const add=sqlite.prepare("INSERT INTO nimo_sketches(title,intention,status,strokes_json,stroke_count,updated_at,paper_color) VALUES(?,?,?,?,1,?,?)");
  for(let i=1;i<=9;i++)add.run("Finished "+i,"private intention","finished",JSON.stringify(strokes),`2026-12-08T10:00:0${i}.000Z`,"#153c3b");
  add.run("Unfinished","private","drawing","[]","2026-12-08T11:00:00.000Z","#313941");
  add.run("Abandoned","private","abandoned","[]","2026-12-08T11:00:01.000Z","#313941");
  return {DB,sqlite};
}

test("gallery wall occupies its own tile and is reachable beside the nook",()=>{
  assert.deepEqual(WORLD_OBJECTS.find(o=>o.id===GALLERY_WALL.id),GALLERY_WALL);
  assert.equal(isWalkable(GALLERY_WALL),false);
  const nook=WORLD_OBJECTS.find(o=>o.kind==="garden_nook");
  assert.equal(GALLERY_WALL.x-GALLERY_WALL.y,nook.x-nook.y);
  assert.equal(GALLERY_WALL.x+GALLERY_WALL.y,nook.x+nook.y-4);
  assert.equal(isWalkable(beside),true);
  assert.equal(isByGalleryWall(beside),true);
  assert.equal(isByGalleryWall(nook),false);
  assert.ok(shortestPath({x:4,y:4},beside)?.length);
});

test("choices cost no read away from the wall, and older worlds remain readable",async()=>{
  assert.deepEqual(await listGalleryChoices({prepare(){throw Error("Unexpected D1 read");}},{x:5,y:5}),[]);
  const {DB}=setup(false);
  assert.deepEqual(await listGalleryChoices(DB,beside),[]);
  assert.equal(await galleryWallSnapshot(DB),null);
});

test("only a finished work can be hung at the wall, and visitors see only that finished artwork",async()=>{
  const {DB,sqlite}=setup();
  assert.equal(await galleryWallSnapshot(DB),null);
  const available=await listGalleryChoices(DB,beside);
  assert.deepEqual(available.map(x=>x.id),[9,8,7,6,5,4]);
  await assert.rejects(setGalleryArtwork(DB,{x:6,y:11},9),/Stand next/);
  await assert.rejects(setGalleryArtwork(DB,beside,10),/finished/);
  await assert.rejects(setGalleryArtwork(DB,beside,11),/finished/);
  assert.match(await setGalleryArtwork(DB,beside,9),/drawing #9/);
  await assert.rejects(setGalleryArtwork(DB,beside,9),/different/);
  const displayed=await galleryWallSnapshot(DB);
  assert.deepEqual(Object.keys(displayed).sort(),["id","ink","paper_color","title"]);
  assert.equal(displayed.paper_color,"#153c3b");
  assert.deepEqual(unpackGalleryInk(displayed.ink),strokes);
  assert.deepEqual((await listGalleryChoices(DB,beside)).map(x=>x.id),[8,7,6,5,4,3]);
  assert.match(await setGalleryArtwork(DB,beside,8),/drawing #8/);
  assert.equal((await galleryWallSnapshot(DB)).title,"Finished 8");
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM nimo_gallery_wall").get().n,1);
});

test("public drawing retains its marks within a fixed size budget",()=>{
  const max=Array.from({length:160},()=>({points:Array.from({length:24},(_,i)=>[i,180-i]),color:"#abcdef",width:16,opacity:.58}));
  const ink=packGalleryInk(max);
  assert.equal(ink.length,MAX_GALLERY_INK_LENGTH);
  assert.equal(ink.length,11520);
  assert.deepEqual(unpackGalleryInk(ink),max);
  assert.deepEqual(unpackGalleryInk("invalid?"),[]);
  assert.deepEqual(unpackGalleryInk(ink+"aaaa"),[]);
});
