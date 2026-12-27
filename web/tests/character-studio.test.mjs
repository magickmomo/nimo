import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync,existsSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import {registerHooks} from "node:module";
import {transpileModule,ModuleKind,ScriptTarget} from "typescript";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {Box3} from "three";
const hook=registerHooks({resolve(s,c,next){if(s.startsWith(".")&&c.parentURL?.startsWith("file:")){
  const path=fileURLToPath(new URL(s,c.parentURL));if(existsSync(path+".ts"))return {url:pathToFileURL(path+".ts").href,shortCircuit:true};}
  return next(s,c);},load(url,c,next){if(!url.endsWith(".ts"))return next(url,c);return {format:"module",shortCircuit:true,source:transpileModule(readFileSync(fileURLToPath(url),"utf8"),{compilerOptions:{module:ModuleKind.ESNext,target:ScriptTarget.ES2022}}).outputText};}});
const {DEFAULT_APPEARANCE,CHARACTER_SLIDERS,parseAppearance}=await import("../../shared/world-model/character-appearance.ts");
const {makePebbleAppearance}=await import("../app/world/three-nimo-appearance.ts");
const {readPreviewHistory,mutateCharacter}=await import("../lib/character-appearance-client.ts");
const bytes=readFileSync(new URL("../public/models/world-005/nimo-pebble.glb",import.meta.url));
const load=async()=>(await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,"")).scene;
test("default appearance preserves actual PR #348 geometry and materials; edits are non-cumulative",async()=>{
  const base=await load(),scene=await load(),edit=makePebbleAppearance(scene);
  edit.apply(DEFAULT_APPEARANCE);
  const get=(n)=>scene.getObjectByName(n);
  const shell=get("Outer_shell"),original=base.getObjectByName("Outer_shell");
  assert.deepEqual(shell.geometry.attributes.position.array,original.geometry.attributes.position.array);
  assert.deepEqual(shell.geometry.attributes.normal.array,original.geometry.attributes.normal.array);
  assert.equal(shell.material.color.getHex(),original.material.color.getHex());
  assert.ok(Math.abs(shell.material.emissive.r-original.material.emissive.r)<1e-6);
  const params={...DEFAULT_APPEARANCE,crownTaper:.2,rearCurvature:.07,visorWidth:.95,eyeSpacing:1.05,legLength:1.1,shell:"#afbd87"};
  edit.apply(params);scene.updateMatrixWorld(true);
  assert.notDeepEqual(shell.geometry.attributes.position.array,original.geometry.attributes.position.array);
  assert.equal(shell.material.color.getHexString(),"afbd87");
  const first=shell.geometry.attributes.position.array.slice();edit.apply(params);assert.deepEqual(shell.geometry.attributes.position.array,first);
  for(const name of ["Foot_Front_L","Foot_Front_R","Foot_Hind_L","Foot_Hind_R"]){
    const box=new Box3().setFromObject(get(name),true);assert.ok(Math.abs(box.min.y)<.005,name+" on ground");
  }
  edit.apply(DEFAULT_APPEARANCE);assert.deepEqual(shell.geometry.attributes.position.array,original.geometry.attributes.position.array);
});
test("all bounds are validated and produce finite geometry",async()=>{
  const scene=await load(),edit=makePebbleAppearance(scene);
  for(const index of [0,1]){
    const params={...DEFAULT_APPEARANCE,...Object.fromEntries(Object.entries(CHARACTER_SLIDERS).map(([k,v])=>[k,v[index]]))};
    assert.ok(parseAppearance(params));edit.apply(params);scene.updateMatrixWorld(true);
    const box=new Box3().setFromObject(scene,true);assert.ok([...box.min,...box.max].every(Number.isFinite));
  }
  assert.equal(parseAppearance({...DEFAULT_APPEARANCE,legLength:NaN}),null);
});
test("isolated preview save and apply is local, versioned, and reversible",async()=>{
  const store=new Map();
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  globalThis.window={dispatchEvent:()=>true};
  const realFetch=globalThis.fetch;globalThis.fetch=()=>{throw Error("Preview must not write to network");};
  try{
    let h=await mutateCharacter(true,{action:"save",name:"Test",appearance:{...DEFAULT_APPEARANCE,width:.9},apply:false});
    assert.equal(h.activeId,null);const id=h.versions[0].id;
    h=await mutateCharacter(true,{action:"apply",id});assert.equal(readPreviewHistory().activeId,id);
    h=await mutateCharacter(true,{action:"apply",id:null});assert.equal(h.activeId,null);assert.equal(h.versions.length,1);
  }finally{globalThis.fetch=realFetch;delete globalThis.localStorage;delete globalThis.window;}
});
test("owner page and write proxy retain auth and preview isolation",()=>{
  const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
  assert.match(read("../app/world/settings/character/page.tsx"),/hasOwnerSession/);
  const route=read("../app/api/world/character-appearance/owner/route.ts");assert.ok(route.indexOf("hasOwnerSession(req)")<route.indexOf("isCharacterPreview()"));assert.match(route,/403/);
  assert.match(read("../lib/character-preview-server.ts"),/VERCEL_ENV!=="production"/);
});
