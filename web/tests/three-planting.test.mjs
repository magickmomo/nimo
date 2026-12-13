import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {Box3,DataTexture,Mesh} from "three";
import ts from "typescript";
async function load(path) {
  const source=readFileSync(new URL(path,import.meta.url),"utf8").replace(/from "three"/g,`from "${import.meta.resolve("three")}"`);
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  return import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
}
const {PREVIEW_BED,plantingDisplayPoint}=await load("../app/world/planting-preview-layout.ts");
const {makeGardenShrub,makeAllotmentBed}=await load("../app/world/three-planting.ts");
function countMeshes(object){let n=0;object.traverse(x=>{if(x instanceof Mesh)n++;});return n;}
test("allotment preview lays out an exact 2x2 over its original planting area",()=>{
  const original=[["plot_001",10,10],["plot_002",11,10],["plot_003",12,10]];
  assert.deepEqual(original.map(p=>plantingDisplayPoint(...p)).concat(plantingDisplayPoint(PREVIEW_BED.id,PREVIEW_BED.x,PREVIEW_BED.y)),
    [{x:10,y:10},{x:11,y:10},{x:10,y:11},{x:11,y:11}]);
  assert.deepEqual(plantingDisplayPoint("shrub_001",2,5),{x:2,y:5});
});
test("the shrub canopy is layered leaf geometry and wildflowers keep the original art",()=>{
  const ramp=new DataTexture(), shrub=makeGardenShrub(ramp,"shrub_001");
  const leaves=shrub.object.getObjectByName("shrub-leaves");
  assert.equal(leaves.isInstancedMesh,true);
  assert.equal(leaves.count,72);
  assert.ok(leaves.castShadow && leaves.instanceColor);
  const bounds=new Box3().setFromObject(shrub.object);
  assert.ok(bounds.max.y>.68 && bounds.max.y<1);
  const map=readFileSync(new URL("../app/world/isometric-world.tsx",import.meta.url),"utf8");
  assert.match(map,/plantKind=sprite.kind==="plot"\|\|sprite.kind==="shrub"\?/);
  assert.match(map,/<Wildflowers blooms=\{sprite.blooms\}/);
  shrub.dispose();ramp.dispose();
});
test("each raised bed fits in one tile and renders real crop stages",()=>{
  const ramp=new DataTexture();
  const beds=["empty","dry","growing","ready"].map(stage=>makeAllotmentBed(ramp,stage,"tomato","#cb615c"));
  assert.ok(countMeshes(beds[3].object)>countMeshes(beds[2].object));
  assert.ok(countMeshes(beds[2].object)>countMeshes(beds[0].object));
  const bounds=new Box3().setFromObject(beds[3].object);
  assert.ok(bounds.min.y>=-1e-6 && bounds.max.x<.5 && bounds.min.x>-.5 && bounds.max.z<.5 && bounds.min.z>-.5);
  const selection=beds[0].object.children.at(-1);
  assert.equal(selection.visible,false);
  beds[0].select(true);assert.equal(selection.visible,true);
  beds.forEach(b=>b.dispose());ramp.dispose();
});
