import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
import {Box3,MeshLambertMaterial,Vector3} from "three";
async function load(path){
  const source=readFileSync(new URL(path,import.meta.url),"utf8");
  const compiled=ts.transpileModule(source.replace(/from "three"/g,`from "${import.meta.resolve("three")}"`),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  return import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
}
const {benchCenter,benchDisplayPoint,insideBenchFootprint,BENCH_ROTATION,BENCH_WIDTH,gardenTreeFruit}=await load("../app/world/three-garden-placement.ts");
const {makeGardenWell,makeGardenBench}=await load("../app/world/three-garden-props.ts");
const {makeFruitTree}=await load("../app/world/three-tree.ts");
test("the two-tile bench and 3D well keep the simulation anchors unchanged",()=>{
  const b=makeGardenBench(),w=makeGardenWell();
  assert.deepEqual(benchCenter(5,12),{x:5,z:11.5});
  assert.deepEqual(benchDisplayPoint(5,12,1,.11),{x:5.11,z:10.5});
  assert.ok(insideBenchFootprint(5,12,5,11)&&insideBenchFootprint(5,12,5,12));
  assert.equal(insideBenchFootprint(5,12,6,12),false);
  const across=new Vector3(1,0,0).applyAxisAngle(new Vector3(0,1,0),BENCH_ROTATION);
  assert.ok(Math.abs(across.x)<1e-9 && across.z===-1);
  const bounds=new Box3();
  for(const mesh of b.object.children)if(mesh.material instanceof MeshLambertMaterial)bounds.union(new Box3().setFromObject(mesh));
  const size=bounds.getSize(new Vector3());
  const well=new Box3().setFromObject(w.object).getSize(new Vector3());
  assert.ok(size.x>1.7 && size.x<=BENCH_WIDTH+.16);
  assert.ok(well.y>.8 && well.x<1.3);
  const layout=readFileSync(new URL("../../shared/world-model/live-garden-layout.ts",import.meta.url),"utf8");
  assert.match(layout,/id:"garden_nook_001",x:5,y:12/);
  assert.match(layout,/id:"well_001",x:10,y:7/);
  b.dispose();w.dispose();
});
test("all five trees match the world's fruit varieties and can use an observed override",()=>{
  const rules=readFileSync(new URL("../../world-worker/src/world/live-garden-rules.ts",import.meta.url),"utf8");
  for(const [,id,fruit] of rules.matchAll(/(tree_\d+): "(amber|blue|red)"/g)){
    assert.equal(gardenTreeFruit(id),fruit);
    const tree=makeFruitTree(id,fruit);
    assert.equal(tree.object.children.filter(mesh=>mesh.name===`decorative-${fruit}-fruit`).length,3);
    tree.dispose();
  }
  assert.equal(gardenTreeFruit("tree_001","blue"),"blue");
});

const {makeGardenOracle}=await load("../app/world/three-oracle.ts");
const {makeGardenRock,makeGardenVending}=await load("../app/world/three-rock-and-vending.ts");
const {oracleDisplayCenter,facingAngle}=await load("../app/world/three-garden-placement.ts");
const shopPlacement=await load("../app/world/three-shop-placement.ts");

test("the bespoke Oracle stays in its existing footprint and brightens on approach",()=>{
  const oracle=makeGardenOracle();
  assert.deepEqual(oracleDisplayCenter(1,13),{x:1.5,z:13.5});
  const size=new Box3().setFromObject(oracle.object,true).getSize(new Vector3());
  assert.ok(size.x<=2&&size.z<=2&&size.y>2.4&&size.y<3);
  const glows=new Set();
  oracle.object.traverse(part=>{if(part.material?.color?.getHex()===0x80cfc2)glows.add(part.material);});
  assert.ok(glows.size>0);
  oracle.setAwake(true);
  assert.ok([...glows].every(mat=>mat.color.getHex()===0xc4fff0));
  oracle.setAwake(false);
  assert.ok([...glows].every(mat=>mat.color.getHex()===0x80cfc2));
  oracle.dispose();
});

test("the 3D rocks and vending machine fit their original single-tile anchors",()=>{
  const rocks=["rock_001","rock_002"].map(makeGardenRock);
  const model=makeGardenVending();
  for(const prop of [...rocks,model]){
    const bounds=new Box3().setFromObject(prop.object,true).getSize(new Vector3());
    assert.ok(bounds.x<1.25&&bounds.z<1.25&&bounds.y>.2);
    prop.select(true);prop.select(false);prop.dispose();
  }
});


test("vending faces the shop center and the Oracle uses the same heading",()=>{
  const {shopDisplayCenter}=shopPlacement;
  const angle=facingAngle({x:7,z:3},shopDisplayCenter(11,4));
  const oracle=makeGardenOracle(angle),vending=makeGardenVending(angle);
  const oracleFront=new Vector3(0,0,1).applyEuler(oracle.object.children[0].rotation);
  const vendingFront=new Vector3(0,0,1).applyEuler(vending.object.rotation);
  assert.ok(oracleFront.distanceTo(vendingFront)<1e-9);
  assert.ok(vendingFront.distanceTo(new Vector3(1,0,0))<1e-9);
  oracle.dispose();vending.dispose();
});
