import assert from "node:assert/strict";
import { test } from "node:test";
import { importTypeScript } from "./import-typescript.mjs";

const live = await importTypeScript(new URL("../../shared/world-model/world-map.ts", import.meta.url));
const { LIVE_GARDEN_RULES } = await importTypeScript(new URL("../src/world/live-garden-rules.ts", import.meta.url));

test("a separate layout drives collision, routes, and perception with no live landmarks",()=>{
 const map=live.createGardenMap({size:5,startPosition:{x:0,y:0},perceptionRadius:2,
   objects:[{id:"starter_tree",kind:"tree",x:1,y:0},{id:"shed",kind:"store",x:2,y:2}],
   footprints:{shed:{width:2,height:1}}});
 assert.equal(map.isWalkable({x:1,y:0}),false);
 assert.equal(map.objectAt({x:3,y:2})?.id,"shed");
 assert.equal(map.isWalkable({x:4,y:4}),true);
 assert.equal(map.isWalkable({x:5,y:4}),false);
 assert.deepEqual(map.shortestPath({x:0,y:0},{x:2,y:0}),[
   {x:0,y:0},{x:0,y:1},{x:1,y:1},{x:2,y:1},{x:2,y:0},
 ]);
 const perception=map.modelPerception({x:0,y:0},5);
 assert.equal(perception.visibleTiles.length,25);
 assert.equal(perception.visionShape,"entire 5x5 world");
 assert.match(perception.coordinates,/range 1–5/);
 assert.equal(map.objectById("oracle_001"),undefined);
 assert.equal(map.withinOracleInteractionArea({x:0,y:0}),false);
 assert.equal(live.WORLD_SIZE,16);
 assert.equal(live.objectById("starter_tree"),undefined);
});

test("invalid configured footprints and blocked start tiles fail before any turn",()=>{
 const start={size:4,startPosition:{x:0,y:0},perceptionRadius:2,objects:[{id:"shed",kind:"store",x:3,y:3}]};
 assert.throws(()=>live.createGardenMap({...start,footprints:{shed:{width:2,height:1}}}),/Invalid footprint/);
 assert.throws(()=>live.createGardenMap({...start,startPosition:{x:3,y:3}}),/start must be .*walkable/);
 assert.throws(()=>live.createGardenMap({...start,objects:[...start.objects,{...start.objects[0],id:"duplicate_tile"}]}),/Overlapping/);
});

test("live worker rules retain food effects and stay separate from public map exports",()=>{
 assert.deepEqual(LIVE_GARDEN_RULES.fruit.hungerDelta,{amber:-35,blue:0,red:18});
 assert.deepEqual(LIVE_GARDEN_RULES.fruit.regrowth,{seed:48162,minSeconds:75,spreadSeconds:46});
 assert.equal(LIVE_GARDEN_RULES.cropGrowthMs,300000);
 assert.equal(LIVE_GARDEN_RULES.inventoryCapacity,9);
 assert.ok(Object.keys(LIVE_GARDEN_RULES.fruit.trees).every(id=>live.objectById(id)?.kind==="tree"));
 assert.ok(!("LIVE_GARDEN_RULES" in live));
});
