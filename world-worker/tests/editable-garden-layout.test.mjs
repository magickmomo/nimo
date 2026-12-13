import test from "node:test";
import assert from "node:assert/strict";
import {importTypeScript} from "./import-typescript.mjs";

const shared=file=>importTypeScript(new URL("../../shared/world-model/"+file,import.meta.url));
const [{decodeGardenTiles,GARDEN_LANDMARKS,GARDEN_TILE_ROWS,LIVE_GARDEN_LAYOUT,LIVE_GARDEN_LANDMARKS},
  {createGardenMap,WORLD_OBJECTS,objectAt}, {GALLERY_WALL,isByGalleryWall}, {TERMINAL,isByTerminal}] =
  await Promise.all(["live-garden-layout.ts","world-map.ts","gallery-wall.ts","terminal.ts"].map(shared));

test("the same fixed landmark anchors are used by collision, rendering and interaction",()=>{
  assert.deepEqual(WORLD_OBJECTS,LIVE_GARDEN_LAYOUT.objects);
  for(const object of WORLD_OBJECTS)assert.equal(objectAt(object).id,object.id);
  assert.deepEqual(GALLERY_WALL,LIVE_GARDEN_LANDMARKS.GA);
  assert.deepEqual(TERMINAL,LIVE_GARDEN_LANDMARKS.PC);
  for(const [object,isBy] of [[GALLERY_WALL,isByGalleryWall],[TERMINAL,isByTerminal]]){
    assert.equal(isBy({x:object.x,y:object.y+1}),true);
    assert.equal(isBy(object),false);
    assert.equal(isBy({x:object.x+1,y:object.y+1}),false);
  }
});

test("moving a token moves its stable ID and collision to the matching column and row",()=>{
  const rows=[...GARDEN_TILE_ROWS];
  const {x,y}=LIVE_GARDEN_LANDMARKS.VM;
  const target={x:0,y:0};
  const replace=(point,token)=>{
    const row=rows[point.y].split(" ");
    row[point.x]=token;
    rows[point.y]=row.join(" ");
  };
  replace({x,y},"..");
  replace(target,"VM");
  const {landmarks,startPosition}=decodeGardenTiles(rows,GARDEN_LANDMARKS,LIVE_GARDEN_LAYOUT.size);
  const moved=createGardenMap({...LIVE_GARDEN_LAYOUT,startPosition,objects:Object.values(landmarks)});
  assert.deepEqual(landmarks.VM,{...GARDEN_LANDMARKS.VM,...target});
  assert.equal(moved.objectAt(target).id,LIVE_GARDEN_LANDMARKS.VM.id);
  assert.equal(moved.isWalkable(target),false);
  assert.equal(moved.isWalkable({x,y}),true);
});

test("invalid boards spell out missing, duplicated, unknown and off-grid changes",()=>{
  const legend={WE:{id:"well",kind:"well"}};
  assert.throws(()=>decodeGardenTiles(["ST WE"],legend,2),/Expected 2 garden rows/);
  assert.throws(()=>decodeGardenTiles(["ST WE",".."],legend,2),/row 2 needs 2 tiles/);
  assert.throws(()=>decodeGardenTiles(["ST WE","WE .."],legend,2),/Duplicate garden token WE at \(1, 2\)/);
  assert.throws(()=>decodeGardenTiles(["ST WE",".. xx"],legend,2),/Unknown garden token xx at \(2, 2\)/);
  assert.throws(()=>decodeGardenTiles(["ST ..",".. .."],legend,2),/Missing garden token WE/);
  assert.throws(()=>decodeGardenTiles(["WE ..",".. .."],legend,2),/Missing garden token ST/);
  const {landmarks,startPosition}=decodeGardenTiles(["ST WE",".. .."],legend,2);
  assert.throws(()=>createGardenMap({size:2,perceptionRadius:2,startPosition,objects:Object.values(landmarks),
    footprints:{well:{width:2,height:1}}}),/Invalid footprint: well/);
  const collisionLegend={WE:{id:"well",kind:"well"},RO:{id:"rock",kind:"rock"}};
  const overlap=decodeGardenTiles(["WE RO","ST .."],collisionLegend,2);
  assert.throws(()=>createGardenMap({size:2,perceptionRadius:2,startPosition:overlap.startPosition,objects:Object.values(overlap.landmarks),
    footprints:{well:{width:2,height:1}}}),/Overlapping garden objects/);
});
