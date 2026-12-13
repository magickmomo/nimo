import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
import {BackSide,Box3,BoxGeometry,DataTexture,Group,Mesh,MeshBasicMaterial,MeshStandardMaterial,MeshToonMaterial,NearestFilter,Vector3} from "three";
const asModule=(source)=>"data:text/javascript;base64,"+Buffer.from(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString("base64");
const palette=asModule(readFileSync(new URL("../app/world/map-hover-color.ts",import.meta.url),"utf8"));
const source=readFileSync(new URL("../app/world/three-illustrated-style.ts",import.meta.url),"utf8")
 .replace('from "three"',`from "${import.meta.resolve("three")}"`).replace('from "./map-hover-color"',`from "${palette}"`);
const {makeGardenToneRamp,groundImportedModel,illustrateGardenProp,setGardenPropHovered}=await import(asModule(source));

test("one four-tone nearest-filter ramp preserves textured surfaces and unlit effects",()=>{
 const ramp=makeGardenToneRamp(),model=new Group(),texture=new DataTexture();
 const shaded=new Mesh(new BoxGeometry(1,1,1),new MeshStandardMaterial({map:texture}));
 const unlit=new Mesh(new BoxGeometry(.4,.4,.4),new MeshBasicMaterial({color:0x79ffee}));
 const original=unlit.material;
 model.add(shaded,unlit);
 illustrateGardenProp(model,ramp);
 assert.equal(ramp.image.data.length,4);
 assert.equal(ramp.minFilter,NearestFilter);
 assert.equal(ramp.magFilter,NearestFilter);
 assert.ok(shaded.material instanceof MeshToonMaterial);
 assert.equal(shaded.material.map,texture);
 assert.equal(shaded.material.gradientMap,ramp);
 assert.equal(unlit.material,original);
 assert.equal(shaded.children[0].material.side,BackSide);
 assert.equal(shaded.children[0].material.depthWrite,false);
 illustrateGardenProp(model,ramp);
 assert.equal(shaded.children.length,1);
});

test("imported model drops to ground and is centered without altering dimensions",()=>{
 const model=new Group();
 model.scale.set(1.3,.7,2);
 model.position.set(3,4,-5);
 model.rotation.y=Math.PI*.18;
 const part=new Mesh(new BoxGeometry(1,4,2),new MeshStandardMaterial());
 part.position.set(-1,.6,2);
 model.add(part);
 const before=new Box3().setFromObject(model,true).getSize(new Vector3());
 const {pivot,size}=groundImportedModel(model);
 const after=new Box3().setFromObject(pivot,true),center=after.getCenter(new Vector3());
 assert.ok(after.getSize(new Vector3()).distanceTo(before)<1e-9);
 assert.ok(size.distanceTo(before)<1e-9);
 assert.ok(Math.abs(center.x)<1e-9&&Math.abs(center.z)<1e-9&&Math.abs(after.min.y)<1e-9);
});

test("hover borrows and restores only the existing object silhouette",()=>{
 const ramp=makeGardenToneRamp(),model=new Group(),other=new Group();
 const body=new Mesh(new BoxGeometry(1,1,1),new MeshStandardMaterial());
 const neighbour=new Mesh(new BoxGeometry(1,1,1),new MeshStandardMaterial());
 model.add(body);other.add(neighbour);
 illustrateGardenProp(model,ramp);illustrateGardenProp(other,ramp);
 const hull=body.children[0],ink=hull.material,original=ink.color.getHex();
 assert.ok(setGardenPropHovered(model,true));
 assert.equal(ink.color.getHex(),0x52a7ff);
 assert.equal(ink.opacity,1);
 assert.equal(ink.userData.gardenInkWidth.value,.06);
 assert.equal(neighbour.children[0].material.color.getHex(),original);
 assert.equal(hull.geometry,body.geometry);
 assert.ok(setGardenPropHovered(model,false));
 assert.equal(ink.color.getHex(),original);
 assert.equal(ink.opacity,.62);
 assert.equal(setGardenPropHovered(new Group(),true),false);
});
