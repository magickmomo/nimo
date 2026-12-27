import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {Box3,OrthographicCamera,Raycaster,Vector3} from "three";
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

// Measure the authored mesh from the reference-matching three-quarter view.
// Values are relative to the full crown-to-sole character height, not pixels
// or world units. This catches silhouette drift without screenshot lighting.
test("pebble's faceplate and eyes stay close to the concept proportions",async()=>{
  const bytes=readFileSync(new URL("../public/models/world-005/nimo-pebble.glb",import.meta.url));
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,"");
  const body=scene.getObjectByName("Outer_shell");
  const rim=scene.getObjectByName("Face_rim");
  const face=scene.getObjectByName("Face_inset");
  scene.getObjectByName("MiningHelmet").removeFromParent();
  scene.updateMatrixWorld(true);
  const camera=new OrthographicCamera(-1,1,1,-1,.1,100);
  camera.position.set(4*Math.sin(.44),1.77,4*Math.cos(.44));
  camera.lookAt(0,.47,0);
  camera.updateMatrixWorld(true);
  function projected(nodes){
    const bounds=new Box3();
    for(const node of nodes){
      const positions=node.geometry.getAttribute("position");
      for(let i=0;i<positions.count;i++){
        bounds.expandByPoint(new Vector3().fromBufferAttribute(positions,i).applyMatrix4(node.matrixWorld).project(camera));
      }
    }
    return bounds;
  }
  const all=[];
  scene.traverse(o=>{if(o.isMesh)all.push(o)});
  const full=projected(all),shell=projected([body]),panel=projected([rim,face]);
  const h=full.max.y-full.min.y;
  const reference=(actual,expected,label,tolerance=.024)=>{
    assert.ok(Math.abs(actual-expected)<tolerance,`${label}: ${actual.toFixed(3)} should be near ${expected}`);
  };
  // Original study: shell x=1074, apex y=125, soles y=675.
  // Purple panel spans x=1094..1315 and y=199..381 (approximately).
  reference((shell.max.x-shell.min.x)/h,.655,"shell width");
  reference((shell.max.y-shell.min.y)/h,.645,"shell height");
  reference((panel.min.x-shell.min.x)/h,.036,"panel inset from shell's left edge");
  reference((shell.max.y-panel.max.y)/h,.135,"crown to faceplate");
  reference((panel.max.x-panel.min.x)/h,.404,"faceplate width");
  reference((panel.max.y-panel.min.y)/h,.333,"faceplate height");
  const eyes=["Eye_L","Eye_R"].map(name=>scene.getObjectByName(name).getWorldPosition(new Vector3()).project(camera)).sort((a,b)=>a.x-b.x);
  for(const [eye,x,y] of [[eyes[0],.123,.289],[eyes[1],.280,.316]]){
    reference((eye.x-shell.min.x)/h,x,"eye horizontal placement");
    reference((shell.max.y-eye.y)/h,y,"eye vertical placement");
  }
});

test("the visor has a flat roof, nearly vertical face and tapered lower edge",async()=>{
  const bytes=readFileSync(new URL("../public/models/world-005/nimo-pebble.glb",import.meta.url));
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,"");
  scene.updateMatrixWorld(true);
  const shell=scene.getObjectByName("Shell"),body=scene.getObjectByName("Outer_shell");
  const rim=scene.getObjectByName("Face_rim"),face=scene.getObjectByName("Face_inset");
  const p=rim.geometry.getAttribute("position");
  const roof=[];
  for(let i=0;i<p.count;i++){
    const x=Math.abs(p.getX(i)),y=p.getY(i),z=p.getZ(i);
    if(x>.04&&x<.12&&y>.648&&z>.16&&z<.300)roof.push({y,z});
  }
  assert.ok(roof.length>0);
  const span=key=>Math.max(...roof.map(p=>p[key]))-Math.min(...roof.map(p=>p[key]));
  assert.ok(span("z")>.10,"roof should extend from front to the shell");
  assert.ok(span("y")<.006,"roof should remain level across its depth");
  function profile(y){
    const ray=new Raycaster(shell.localToWorld(new Vector3(0,y,1)),new Vector3(0,0,-1));
    const outer=ray.intersectObjects([rim,face],false)[0].point.z;
    const skin=ray.intersectObject(body,false)[0].point.z;
    return {outer,gap:outer-skin};
  }
  assert.ok(Math.abs(profile(.58).outer-profile(.40).outer)<.012,"face is nearly vertical");
  assert.ok(profile(.64).gap>.09,"roof projects ahead of the receding crown");
  assert.ok(profile(.34).gap<.025,"lower edge tucks close to the shell");
  assert.ok(profile(.34).gap>0,"lower edge stays outside the shell");
});

test("pebble's rear is fuller without changing the front, height or width",async()=>{
  const bytes=readFileSync(new URL("../public/models/world-005/nimo-pebble.glb",import.meta.url));
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,"");
  const body=scene.getObjectByName("Outer_shell");
  scene.updateMatrixWorld(true);
  const bounds=new Box3().setFromObject(body,true);
  const close=(actual,expected,label)=>assert.ok(Math.abs(actual-expected)<.002,label);
  close(bounds.min.x,-.32657,"unchanged left outline");
  close(bounds.max.x,.32657,"unchanged right outline");
  close(bounds.min.y,.30576,"unchanged belly");
  close(bounds.max.y,.93576,"unchanged crown");
  close(bounds.max.z,.24792,"unchanged front shell");
  close(bounds.min.z,-.33368,"fuller rear shell");
});
