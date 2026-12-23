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
  // The active renderer’s heading and seated foot clearance are tested
  // against the actual onion rig in three-nimo-onion-animation.test.mjs.
});

test("the felt capsule keeps both long leg pairs in a centred, aligned stance",()=>{
  const bytes=readFileSync(new URL("../public/models/world-005/nimo.glb",import.meta.url));
  const glb=JSON.parse(bytes.toString("utf8",20,20+bytes.readUInt32LE(12)));
  const node=name=>glb.nodes.find(n=>n.name===name);
  const left=node("Leg_Front_L").translation[0], right=node("Leg_Front_R").translation[0];
  assert.ok(Math.abs(left+right)<.001 && right-left<.19);
  assert.equal(left,node("Leg_Hind_L").translation[0]);
  assert.equal(right,node("Leg_Hind_R").translation[0]);
  assert.notEqual(node("Leg_Front_L").translation[2],node("Leg_Hind_L").translation[2]);
  const body=glb.meshes[node("Outer shell").mesh].primitives[0].attributes;
  assert.ok(body.COLOR_0!==undefined,"keep subtle texture without a separate image");
  for(const side of ["L","R"]){
    const parent=node("Leg_Front_"+side);
    const thigh=parent.children.map(i=>glb.nodes[i]).find(n=>n.name.startsWith("Leg "));
    const bounds=glb.accessors[glb.meshes[thigh.mesh].primitives[0].attributes.POSITION];
    assert.ok(bounds.max[1]-bounds.min[1]>.4,"preserve the long legs");
  }
});

test("idle, thinking, walking and sleep retain travel heading; seated poses face the bench",async()=>{
  const {default:ts}=await import("typescript");
  const src=readFileSync(new URL("../app/world/three-nimo-facing.ts",import.meta.url),"utf8");
  const {outputText}=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
  const {nimoPoseHeading,easeNimoHeading,NIMO_INITIAL_HEADING}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
  const walkAway=-3*Math.PI/4,bench=Math.PI/2;
  for(const mode of ["idle","think","walk","sleep","ground-rest"])assert.equal(nimoPoseHeading(mode,walkAway,bench),walkAway);
  for(const mode of ["bench-rest","bench-sleep"])assert.equal(nimoPoseHeading(mode,walkAway,bench),bench);
  for(const mode of ["idle","think","ground-rest"])assert.equal(nimoPoseHeading(mode,walkAway,bench,0),0);
  for(const mode of ["walk","sleep"])assert.equal(nimoPoseHeading(mode,walkAway,bench,0),walkAway);
  for(const mode of ["bench-rest","bench-sleep"])assert.equal(nimoPoseHeading(mode,walkAway,bench,0),bench);
  assert.equal(NIMO_INITIAL_HEADING,0,"initial heading is cardinal, never diagonal");
  const turns=(from,to)=>Math.abs(easeNimoHeading(from,to,1)-from);
  assert.ok(turns(Math.PI-.1,-Math.PI+.1)<.21,"take the short arc across the angle wrap");
  assert.equal(easeNimoHeading(walkAway,NIMO_INITIAL_HEADING,0),walkAway);
});
