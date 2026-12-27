import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import * as nodeModule from 'node:module';
import {test} from 'node:test';
import {transpileModule,ModuleKind,ScriptTarget} from 'typescript';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Box3,Vector3} from 'three';
test('pebble Nimo keeps the active four-foot garden animation modes', {skip:typeof nodeModule.registerHooks!=='function' && 'requires Node 22.15 or newer'},async t=>{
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
  const linePaths=[];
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
   const publicPath=new URL('../public'+uri.split('?')[0],import.meta.url);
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
  assert.equal(get('MiningHelmet').visible,false);
  assert.ok(get('Face_rim').visible && get('Face_inset').visible);
  assert.equal(m.object.getObjectByName('Continuous_visor_strap'),undefined);
  assert.equal(m.object.getObjectByName('Sprout'),undefined);
  assert.equal(sleep.visible,false);
  assert.equal(get('Eye_L').visible,true);
  set('walk');
  assert.equal(pivot.rotation.y,heading);
  assert.ok(get('Leg_Front_L').rotation.x*get('Leg_Front_R').rotation.x<0);
  assert.equal(get('Leg_Hind_R').rotation.x,get('Leg_Front_L').rotation.x);
  assert.equal(get('Leg_Hind_L').rotation.x,get('Leg_Front_R').rotation.x);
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
    assert.ok(bounds.min.y>.315,'foot must clear the seat even at the lowest edge');
    const pos=foot.getWorldPosition(new Vector3());
    const hip=leg.getWorldPosition(new Vector3());
    assert.ok(pos.clone().sub(hip).dot(new Vector3(Math.sin(BENCH_ROTATION),0,Math.cos(BENCH_ROTATION)))>.11,'foot forward of hip');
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
