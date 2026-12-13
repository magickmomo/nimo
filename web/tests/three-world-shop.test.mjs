import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";

test("Three.js uses the unchanged World 005 shop model at the existing store",()=>{
  const asset=readFileSync(new URL("../public/models/world-005/shop.glb",import.meta.url));
  const gitBlob=createHash("sha1").update("blob "+asset.length+"\0").update(asset).digest("hex");
  assert.equal(gitBlob,"df28fff22f285c6322b7135acf65999f0a4f2e64");
  assert.equal(asset.toString("ascii",0,4),"glTF");
  const bytes=asset.readUInt32LE(12);
  const {images}=JSON.parse(asset.toString("utf8",20,20+bytes));
  assert.ok(images.length&&images.every(image=>image.bufferView!==undefined),"Textures must be self-contained");
});


test("the enlarged shop stays centred on the visual five-by-three footprint",async()=>{
  const placement=readFileSync(new URL("../app/world/three-shop-placement.ts",import.meta.url),"utf8");
  const compiled=ts.transpileModule(placement,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
  const {SHOP_ID,SHOP_DISPLAY_WIDTH,SHOP_DISPLAY_DEPTH,SHOP_DISPLAY_HEIGHT,shopDisplayCenter,shopDisplayCorners,shopDisplayScale}=
    await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
  assert.equal(SHOP_ID,"store_001");
  assert.equal(SHOP_DISPLAY_WIDTH,4.92);
  assert.equal(SHOP_DISPLAY_DEPTH,2.92);
  assert.equal(SHOP_DISPLAY_HEIGHT,4.65);
  assert.deepEqual(shopDisplayCenter(11,4),{x:13,z:3});
  const corners=shopDisplayCorners();
  assert.deepEqual(corners,[{x:-2.46,z:-1.46},{x:2.46,z:-1.46},{x:2.46,z:1.46},{x:-2.46,z:1.46}]);
  const dimensions={x:.7975,y:.9479,z:.9913};
  const scale=shopDisplayScale(dimensions);
  assert.ok(dimensions.x*scale<=2.92 && dimensions.z*scale<=4.92);
  assert.ok(dimensions.z*scale>3.5,"Shop mesh widens while keeping its proportions");
  const layout=readFileSync(new URL("../../shared/world-model/live-garden-layout.ts",import.meta.url),"utf8");
  const code=ts.transpileModule(layout,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
  const {LIVE_GARDEN_LANDMARKS,GARDEN_FOOTPRINTS}=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
  const shop=LIVE_GARDEN_LANDMARKS.SH;
  assert.equal(shop.id,SHOP_ID);
  assert.equal(GARDEN_FOOTPRINTS[SHOP_ID],undefined);
  assert.ok(shopDisplayCenter(11,4).x+corners[1].x<=15.5);
});
