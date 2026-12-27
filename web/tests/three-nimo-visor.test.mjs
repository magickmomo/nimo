import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
import {Raycaster,Vector3,Group} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

async function load(name){
  const bytes=readFileSync(new URL("../public/models/world-005/"+name+".glb",import.meta.url));
  return (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,"")).scene;
}
async function helper(){
  const src=readFileSync(new URL("../app/world/three-nimo-visor.ts",import.meta.url),"utf8");
  const {outputText}=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
  const js=outputText.replace(/from ["']three["']/g, "from "+JSON.stringify(import.meta.resolve("three")));
  return import("data:text/javascript;base64,"+Buffer.from(js).toString("base64"));
}

test("rounded Nimo wears the actual onion visor, with visible eyes and a snug strap",async()=>{
  const [round,onion,{fitOnionVisor}]=await Promise.all([load("nimo"),load("nimo-onion"),helper()]);
  const shell=round.getObjectByName("Shell");
  const oldEye=shell.getObjectByName("Eye_L");
  const oldHelmet=shell.getObjectByName("MiningHelmet");
  const oldPosition=shell.position.clone();
  const fitted=fitOnionVisor(shell,onion);
  assert.ok(fitted);
  assert.ok(shell.position.equals(oldPosition));
  assert.equal(shell.getObjectByName("MiningHelmet"),oldHelmet);
  assert.equal(oldEye.visible,false);
  assert.equal(shell.getObjectByName("Face_inset").visible,false);
  assert.equal(shell.getObjectByName("Face_rim").visible,false);
  assert.equal(fitted.eyes.length,2);
  for(const eye of fitted.eyes){
    assert.equal(eye.parent,shell,"sleep/blink uses the original shell-local eye positions");
    assert.equal(eye.material.name,onion.getObjectByName(eye.name).material.name);
  }
  const lens=fitted.visor.getObjectByName("Recessed_smoked_glass");
  const donorLens=onion.getObjectByName(lens.name);
  assert.equal(lens.geometry.getAttribute("position").count,donorLens.geometry.getAttribute("position").count);
  assert.notEqual(lens.geometry,donorLens.geometry);
  // Test the exact loaded meshes in shell-local coordinates.
  shell.removeFromParent();shell.position.set(0,0,0);shell.updateMatrixWorld(true);
  for(const eye of fitted.eyes){
    const ray=new Raycaster(new Vector3(eye.position.x,eye.position.y,1),new Vector3(0,0,-1));
    const hits=ray.intersectObjects([fitted.visor,eye],true);
    assert.ok(hits.length);
    assert.equal(hits[0].object,eye,"glass must not hide the gold eye");
  }
  const strap=fitted.visor.getObjectByName("Continuous_visor_strap");
  const body=shell.getObjectByName("Outer_shell");
  for(const origin of [new Vector3(1,.465,0),new Vector3(-1,.465,0),new Vector3(0,.465,-1)]){
    const dir=new Vector3(-origin.x,0,-origin.z).normalize();
    const ray=new Raycaster(origin,dir);
    const strapHit=ray.intersectObject(strap)[0],bodyHit=ray.intersectObject(body)[0];
    assert.ok(strapHit&&bodyHit,"belt wraps the side and back");
    assert.ok(strapHit.distance<bodyHit.distance,"belt stays outside the shell");
    assert.ok(bodyHit.distance-strapHit.distance<.04,"belt sits close to the shell");
  }
  // Existing body/leg pivots and source onion remain available.
  assert.ok(round.getObjectByName("Leg_Front_L"));
  assert.ok(onion.getObjectByName("Eye_L").visible);
});

test("missing visor asset leaves the original face untouched",async()=>{
  const [round,{fitOnionVisor}]=await Promise.all([load("nimo"),helper()]);
  const shell=round.getObjectByName("Shell");
  assert.equal(fitOnionVisor(shell,new Group()),undefined);
  assert.equal(shell.getObjectByName("Eye_L").visible,true);
  assert.equal(shell.getObjectByName("Face_inset").visible,true);
});
