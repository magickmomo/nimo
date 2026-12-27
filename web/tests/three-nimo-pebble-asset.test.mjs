import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {Box3,Raycaster,Vector3} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

test("pebble Nimo is a lightweight, self-contained lower-heavy shell with a plain face",async()=>{
  const bytes=readFileSync(new URL("../public/models/world-005/nimo-pebble.glb",import.meta.url));
  assert.equal(bytes.toString("ascii",0,4),"glTF");
  assert.equal(bytes.readUInt32LE(4),2);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  assert.ok(bytes.length<250_000);
  const glb=JSON.parse(bytes.toString("utf8",20,20+bytes.readUInt32LE(12)));
  assert.ok(glb.buffers.every(b=>!b.uri)&&!glb.images?.length);
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,"");
  const get=name=>{
    const node=scene.getObjectByName(name);
    assert.ok(node,name);return node;
  };
  const shell=get("Shell"),body=get("Outer_shell");
  assert.equal(body.parent,shell);
  assert.ok(body.geometry.getAttribute("color"));
  const v=body.geometry.getAttribute("position");
  let upper=0,lower=0;
  for(let i=0;i<v.count;i++){
    const y=v.getY(i),x=Math.abs(v.getX(i));
    if(y>.12&&y<.22)upper=Math.max(upper,x);
    if(y<-.12&&y>-.22)lower=Math.max(lower,x);
  }
  assert.ok(lower>upper*1.08,"widest section should sit below the middle");
  const helmet=get("MiningHelmet");
  assert.equal(helmet.parent,shell);
  helmet.removeFromParent();
  assert.equal(scene.getObjectByName("Continuous_visor_strap"),undefined);
  assert.equal(scene.getObjectByName("Sprout"),undefined);
  const rim=get("Face_rim"),face=get("Face_inset");
  assert.equal(rim.parent,shell);
  assert.equal(face.parent,shell);
  scene.updateMatrixWorld(true);
  for(const side of ["L","R"]){
    const eye=get("Eye_"+side);
    assert.equal(eye.parent,shell);
    const pos=eye.getWorldPosition(new Vector3());
    const origin=pos.clone().add(new Vector3(0,0,1));
    const hits=new Raycaster(origin,new Vector3(0,0,-1)).intersectObjects([rim,face,body,eye]);
    assert.equal(hits[0]?.object,eye,"eye must sit in front of the panel and shell");
    const front=get("Leg_Front_"+side),hind=get("Leg_Hind_"+side);
    assert.notEqual(front.position.z,hind.position.z);
    assert.equal(front.position.x,hind.position.x);
    for(const leg of [front,hind]){
      const boot=leg.children.find(n=>n.name.startsWith("Foot_"));
      assert.ok(boot?.isMesh);
      const box=new Box3().setFromObject(boot,true);
      assert.ok(Math.abs(box.min.y)<.005,"each foot should be grounded");
    }
  }
});
