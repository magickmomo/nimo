import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {test} from "node:test";

test("Three.js uses the unchanged World 005 shop model at the existing store",()=>{
  const asset=readFileSync(new URL("../public/models/world-005/shop.glb",import.meta.url));
  const gitBlob=createHash("sha1").update("blob "+asset.length+"\0").update(asset).digest("hex");
  assert.equal(gitBlob,"df28fff22f285c6322b7135acf65999f0a4f2e64");
  assert.equal(asset.toString("ascii",0,4),"glTF");
  const bytes=asset.readUInt32LE(12);
  const {images}=JSON.parse(asset.toString("utf8",20,20+bytes));
  assert.ok(images.length&&images.every(image=>image.bufferView!==undefined),"Textures must be self-contained");
});
