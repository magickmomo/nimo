import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import * as nodeModule from 'node:module';
import {test} from 'node:test';
import {transpileModule,ModuleKind,ScriptTarget} from 'typescript';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Box3,Vector3} from 'three';
test('pebble Nimo retains the live four-leg animation modes', {skip:typeof nodeModule.registerHooks!=='function' && 'requires Node 22.15 or newer'},async t=>{
  const hook=nodeModule.registerHooks({resolve(s,c,next){
   if(s.startsWith('.')&&c.parentURL?.startsWith('file:')){
    const path=fileURLToPath(new URL(s,c.parentURL));
    if(existsSync(path+'.ts')) return {url:pathToFileURL(path+'.ts').href,shortCircuit:true};
   }
   return next(s,c);
  },load(url,c,next){
   if(!url.endsWith('.ts'))return next(url,c);
   return {format:'module',shortCircuit:true,source:transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:{module:ModuleKind.ESNext,target:ScriptTarget.ES2022}}).outputText};
  }});
  const linePaths=[];const loaded=[];
  globalThis.self=globalThis;
  globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
  globalThis.ProgressEvent??=class ProgressEvent extends Event{constructor(t,p){super(t);Object.assign(this,p);}};
  globalThis.document={createElement:function(tag){
   assert.equal(tag,'canvas');return {getContext:()=>({
   beginPath(){},moveTo(...p){linePaths.push(p)},lineTo(...p){linePaths.push(p)},
   stroke(){},fill(){},roundRect(){},arc(){}
   })};
  }};
  const real=GLTFLoader.prototype.loadAsync;
  t.after(()=>{ GLTFLoader.prototype.loadAsync=real;hook.deregister(); });
  GLTFLoader.prototype.loadAsync=function(uri){
   loaded.push(uri);const publicPath=new URL('../public'+uri.split('?')[0],import.meta.url);
   return this.parseAsync(Uint8Array.from(readFileSync(publicPath)).buffer,'').catch(e=>{console.warn(uri,String(e));throw e});
  };
  const {loadThreeNimo}=await import('../app/world/three-nimo.ts');
  const {makeGardenToneRamp}=await import('../app/world/three-illustrated-style.ts');
  const {BENCH_ROTATION}=await import('../app/world/three-garden-placement.ts');
  const ramp=makeGardenToneRamp();let drew;
  t.after(()=>ramp.dispose());
  const redraw=new Promise(resolve=>drew=resolve);
  const m=await loadThreeNimo(ramp,()=>false,()=>drew());
  t.after(()=>m.dispose());
  assert.match(loaded[0],/nimo-pebble\.glb/);
  assert.ok(m.object.getObjectByName('Face_inset')?.visible);
  assert.ok(!m.object.getObjectByName('Onion visor fitted to round shell'));
  const get=n=>{const a=m.object.getObjectByName(n);assert.ok(a,n);return a};
  const [pivot,shadow,,sleep,thought]=m.object.children;
  const heading=-1.2;
  const set=(mode,{helmet=false,think=false,reduced=false}={})=>{
   const bench=mode.startsWith('bench');
   m.place(0,0,mode,22,4,heading,false,helmet,0,bench?.31:0,think);
   m.pose(2,reduced);
   m.object.updateMatrixWorld(true);
  };
  set('idle',{reduced:true});
  assert.equal(pivot.rotation.y,heading);
  assert.equal(sleep.visible,false);
  assert.equal(get('Eye_L').visible,true);
  set('walk');
  assert.equal(pivot.rotation.y,heading);
  assert.ok(get('Leg_Front_L').rotation.x*get('Leg_Front_R').rotation.x<0);
  assert.equal(get('Leg_Front_L').rotation.x,get('Leg_Hind_R').rotation.x);
  assert.equal(get('Leg_Front_R').rotation.x,get('Leg_Hind_L').rotation.x);
  m.place(0,0,"idle",0,0,undefined,false,false,0);
  m.pose(2,false);
  assert.equal(pivot.rotation.y,heading,"arrival retains last walking heading");
  assert.equal(get("Leg_Front_L").rotation.x,0,"arrival ends walking gait");
  m.place(0,0,"idle",0,0,undefined,false,false,0,0,false,Math.PI/2);
  assert.equal(pivot.rotation.y,Math.PI/2,"interaction overrides the last walking heading");
  m.place(0,0,"think",0,0,undefined,false,false,0,0,true,Math.PI/2);
  assert.equal(pivot.rotation.y,Math.PI/2,"thinking retains interaction facing");
  m.place(0,0,"walk",0,0,heading,false,false,0,0,false,Math.PI/2);
  assert.equal(pivot.rotation.y,heading,"walking wins over stale interaction facing");
  set('ground-rest',{reduced:true});
  assert.equal(sleep.visible,false);
  assert.ok(get('Leg_Front_L').scale.y<1);
  set('sleep');
  assert.ok(sleep.visible&&sleep.children.length===4);
  assert.equal(get('Eye_L').visible,false);
  assert.ok(linePaths.some(x=>x[0]===16&&x[1]===20),"Z shape drawn on texture");
  const firstZ=sleep.children[0].position.clone();m.pose(2.8,false);
  assert.notDeepEqual(sleep.children[0].position.toArray(),firstZ.toArray());
  for(const mode of ['bench-rest','bench-sleep']){
   set(mode,{reduced:true});
   assert.equal(pivot.rotation.y,BENCH_ROTATION);
   assert.equal(m.object.position.y,.31);
   assert.equal(shadow.visible,false);
   for(const name of ['Leg_Front_L','Leg_Front_R','Leg_Hind_L','Leg_Hind_R']){
    const leg=get(name),foot=leg.children.find(o=>o.name.startsWith('Foot_'));
    assert.ok(foot?.isMesh);
    const bounds=new Box3().setFromObject(foot,true);
    assert.ok(bounds.min.y>.31,'foot must clear the seat even at the lowest edge');
    const pos=foot.getWorldPosition(new Vector3());
    const hip=leg.getWorldPosition(new Vector3());
    assert.ok(pos.clone().sub(hip).dot(new Vector3(Math.sin(BENCH_ROTATION),0,Math.cos(BENCH_ROTATION))) > .08,'foot forward of hip');
   }
   assert.equal(sleep.visible,mode==='bench-sleep');
  }
  set('think',{think:true,reduced:true});
  assert.equal(thought.visible,true);
  assert.equal(sleep.visible,false);
  assert.equal(get('Eye_R').visible,true);
  set('idle',{helmet:true,reduced:true});
  await Promise.race([redraw,new Promise((_,rej)=>setTimeout(()=>rej(Error('Helmet did not load')),3000))]);
  assert.equal(get('MiningHelmet').visible,false);
  assert.equal(get('Grab3D mint miner helmet').visible,true);
  set('idle',{reduced:true});
  assert.equal(get('MiningHelmet').visible,false);
  assert.equal(get('Grab3D mint miner helmet').visible,false);

});

test("pebble asset refits the original face proportions while keeping all four legs and gear",()=>{
 const load=name=>{const bytes=readFileSync(new URL('../public/models/world-005/'+name+'.glb',import.meta.url));assert.ok(bytes.length<250000);return JSON.parse(bytes.toString("utf8",20,20+bytes.readUInt32LE(12)));};
 const old=load("nimo"),pebble=load("nimo-pebble");
 const get=(g,name)=>{const node=g.nodes.find(n=>n.name===name);assert.ok(node,name);return node;};
 const bounds=(g,name)=>{const n=get(g,name);return g.accessors[g.meshes[n.mesh].primitives[0].attributes.POSITION];};
 const same=(a,b)=>assert.ok(a.every((x,i)=>Math.abs(x-b[i])<.00001));
 for(const row of ["Front","Hind"])for(const side of ["L","R"]){
  const id=row+"_"+side;
  same(get(old,"Leg_"+id).translation,get(pebble,"Leg_"+id).translation);
  for(const name of ["Leg "+row+" "+side,"Foot "+row+" "+side]){
   same(get(old,name).translation,get(pebble,name).translation);
   same(bounds(old,name).min,bounds(pebble,name).min);
   same(bounds(old,name).max,bounds(pebble,name).max);
  }
 }
 same(get(old,"Shell").translation,get(pebble,"Shell").translation);
 same(get(old,"Nimo").scale,get(pebble,"Nimo").scale);
 assert.ok(get(pebble,"MiningHelmet").children.length);
 assert.ok(bounds(pebble,"Outer shell").max[0]>bounds(old,"Outer shell").max[0]);
 assert.ok(bounds(pebble,"Outer shell").max[2]>bounds(old,"Outer shell").max[2]);
 same([bounds(old,"Outer shell").max[1]],[bounds(pebble,"Outer shell").max[1]]);
 for(const name of ["Face rim","Face inset"]){
  const a=bounds(old,name),b=bounds(pebble,name);
  assert.ok(Math.abs((b.max[0]-b.min[0])/(a.max[0]-a.min[0])-.92)<.001);
  assert.ok(Math.abs((b.max[1]-b.min[1])/(a.max[1]-a.min[1])-.97)<.001);
  assert.ok(get(pebble,name).translation[2]>get(old,name).translation[2]);
 }
 for(const name of ["Eye_L","Eye_R"]){
  same(bounds(old,name).min,bounds(pebble,name).min);
  same(bounds(old,name).max,bounds(pebble,name).max);
  assert.ok(Math.abs(get(pebble,name).translation[0]/get(old,name).translation[0]-.92)<.001);
 }
 assert.ok(!pebble.nodes.some(n=>n.name.includes("strap")));
});
