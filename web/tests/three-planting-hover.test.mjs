import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
import {BoxGeometry,Color,Group,InstancedMesh,Mesh,MeshBasicMaterial,MeshToonMaterial,OrthographicCamera,Scene} from "three";

const asModule=(s)=>"data:text/javascript;base64,"+Buffer.from(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText).toString("base64");
const palette=asModule(readFileSync(new URL("../app/world/map-hover-color.ts",import.meta.url),"utf8"));
const source=readFileSync(new URL("../app/world/three-planting-hover.ts",import.meta.url),"utf8")
 .replace('from "three"',`from "${import.meta.resolve("three")}"`).replace('from "./map-hover-color"',`from "${palette}"`);
const {makePlantingHover}=await import(asModule(source));

test("a plant mask uses only live surfaces, including leaf instances, and restores renderer state",()=>{
 const kit=makePlantingHover(),scene=new Scene(),camera=new OrthographicCamera(),plant=new Group(),next=new Group();
 const leaves=new InstancedMesh(new BoxGeometry(),new MeshToonMaterial(),2);
 const marker=new Mesh(new BoxGeometry(),new MeshBasicMaterial());
 const nextStage=new Mesh(new BoxGeometry(),new MeshToonMaterial());
 plant.add(leaves,marker);next.add(nextStage);scene.add(plant,next);
 const lastTarget={base:true};let current=lastTarget,color=new Color(0x102233),alpha=.3;
 const draws=[];
 const renderer={shadowMap:{enabled:true},getRenderTarget:()=>current,setRenderTarget:v=>{current=v;},
  getClearColor:c=>c.copy(color),getClearAlpha:()=>alpha,setClearColor:(c,a)=>{color.set(c);alpha=a;},clear:()=>{},
  render:(s,c)=>draws.push({scene:s,target:current,layers:c.layers.mask,override:s.overrideMaterial})};
 kit.draw(renderer,scene,camera,400,300);
 assert.equal(draws.length,0);
 assert.equal(kit.setTarget(plant),true);
 assert.equal(leaves.layers.mask,1|(1<<30));
 assert.equal(marker.layers.mask,1);
 kit.draw(renderer,scene,camera,400,300);
 assert.equal(draws.length,2);
 assert.equal(draws[0].scene,scene);
 assert.equal(draws[0].layers,1<<30);
 assert.ok(draws[0].override instanceof MeshBasicMaterial);
 assert.equal(draws[1].target,lastTarget);
 assert.equal(camera.layers.mask,1);
 assert.equal(scene.overrideMaterial,null);
 assert.equal(renderer.shadowMap.enabled,true);
 assert.equal(color.getHex(),0x102233);
 assert.equal(alpha,.3);
 kit.setTarget(next);
 assert.equal(leaves.layers.mask,1);
 assert.equal(nextStage.layers.mask,1|(1<<30));
 kit.dispose();
 assert.equal(nextStage.layers.mask,1);
});
