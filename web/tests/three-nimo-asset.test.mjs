import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";

test("Nimo's preview GLB is self-contained and exposes independent animation pivots", () => {
  const bytes=readFileSync(new URL("../public/models/world-005/nimo.glb",import.meta.url));
  assert.equal(bytes.toString("ascii",0,4),"glTF");
  assert.equal(bytes.readUInt32LE(4),2);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  assert.ok(bytes.length<250_000,"the character should remain light enough for the map");
  const json=JSON.parse(bytes.toString("utf8",20,20+bytes.readUInt32LE(12)));
  for(const name of ["Shell","MiningHelmet","Leg_Front_L","Leg_Front_R","Leg_Hind_L","Leg_Hind_R"]){
    const node=json.nodes.find(node=>node.name===name);
    assert.ok(node?.children?.length,"missing pivot "+name);
  }
  for(const name of ["Eye_L","Eye_R"]){
    const eye=json.nodes.find(node=>node.name===name);
    assert.ok(eye?.mesh!==undefined,"missing eye "+name);
    const bounds=json.accessors[json.meshes[eye.mesh].primitives[0].attributes.POSITION];
    assert.ok(Math.abs((bounds.max[0]-bounds.min[0])-(bounds.max[1]-bounds.min[1]))<.001,
      "eyes should be round when viewed from the front");
  }
  const shell=json.nodes.find(node=>node.name==="Shell");
  assert.ok(shell.children.some(index=>json.nodes[index].name==="MiningHelmet"),
    "the helmet needs to move with the breathing shell");
  assert.ok(json.buffers.every(buffer=>!buffer.uri));
  assert.ok(!json.images?.length);
});
