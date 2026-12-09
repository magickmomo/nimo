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

test("all four seated feet point forward and stay above the seat",async()=>{
  const {default:ts}=await import("typescript");
  const source=readFileSync(new URL("../app/world/three-nimo-seat-pose.ts",import.meta.url),"utf8");
  const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
  const {NIMO_SEATED_LEGS}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
  const bytes=readFileSync(new URL("../public/models/world-005/nimo.glb",import.meta.url));
  const json=JSON.parse(bytes.toString("utf8",20,20+bytes.readUInt32LE(12)));
  for(const [kind,pose] of Object.entries(NIMO_SEATED_LEGS)){
    for(const side of ["L","R"]){
      const hip=json.nodes.find(n=>n.name===`Leg_${kind==="front"?"Front":"Hind"}_${side}`);
      const foot=hip.children.map(i=>json.nodes[i]).find(n=>n.name.startsWith("Foot "));
      const box=json.accessors[json.meshes[foot.mesh].primitives[0].attributes.POSITION];
      const projected=([y,z])=>{
        const up=(y+foot.translation[1])*pose.length,forward=z+foot.translation[2];
        return {height:pose.hipHeight+up*Math.cos(pose.pitch)-forward*Math.sin(pose.pitch),
          forward:up*Math.sin(pose.pitch)+forward*Math.cos(pose.pitch)};
      };
      const corners=[box.min[1],box.max[1]].flatMap(y=>[box.min[2],box.max[2]].map(z=>projected([y,z])));
      assert.ok(corners.every(p=>p.height>0.005),foot.name+" intersects the seat");
      assert.ok(corners.every(p=>p.forward>0.12),foot.name+" should extend in front of its hip");
    }
  }
  const renderer=readFileSync(new URL("../app/world/three-nimo.ts",import.meta.url),"utf8");
  assert.match(renderer,/pivot.rotation.y=seated\?BENCH_ROTATION/);
  assert.match(renderer,/shellRestY-\(seated \? \.26/);
});
