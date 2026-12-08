import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";

test("Nimo's preview GLB is self-contained and exposes independent animation pivots", () => {
  const bytes=readFileSync(new URL("../public/models/world-005/nimo.glb",import.meta.url));
  assert.equal(bytes.toString("ascii",0,4),"glTF");
  assert.equal(bytes.readUInt32LE(4),2);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  assert.ok(bytes.length<150_000,"the character should remain light enough for the map");
  const json=JSON.parse(bytes.toString("utf8",20,20+bytes.readUInt32LE(12)));
  for(const name of ["Shell","Leg_L","Leg_R","Arm_L","Arm_R"]){
    const node=json.nodes.find(node=>node.name===name);
    assert.ok(node?.children?.length,"missing pivot "+name);
  }
  assert.ok(json.buffers.every(buffer=>!buffer.uri));
  assert.ok(!json.images?.length);
});
