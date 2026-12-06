import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript} from "./import-typescript.mjs";

const {blankSave,cropMs,cap}=await importTypeScript(new URL("../src/world-005/state.ts",import.meta.url));
const {runTurn,parseCommand,prepareBrainTurn}=await importTypeScript(new URL("../src/world-005/turn.ts",import.meta.url));
const {snapshot,observe,positioned}=await importTypeScript(new URL("../src/world-005/observation.ts",import.meta.url));
const {default:worker,World005Preview}=await importTypeScript(new URL("../src/world-005/entry.ts",import.meta.url));

const p=(x,y)=>({x,y});
const command=(state,name,extras={},id=`turn-${state.version}`)=>({id,observationVersion:state.version,choice:{name,...extras}});
function run(state,name,extras,at=100,expected=true) {
  const result=runTurn(state,command(state,name,extras),at,()=>0);
  assert.equal(result.trace.applied,expected,result.trace.outcome);
  return result.state;
}
const walk=(state,x,y)=>run(state,"walk",{target:p(x,y)});

test("harvested food can be eaten and missing food is rejected",()=>{
 let state=blankSave();
 state.fullness=50;
 state.produce.turnip=1;
 assert.ok(observe(state,100).actions.includes("eat"));
 state=run(state,"eat",{item:"turnip"});
 assert.equal(state.fullness,70);
 assert.equal(state.produce.turnip,0);
 state=run(state,"eat",{item:"turnip"},100,false);
 assert.equal(state.fullness,70);
});

test("blank local world has no active memory, visitor or live landmarks",()=>{
 const state=blankSave();
 assert.ok(Object.values(state.cognitive).every(v=>v===null||v.length===0));
 assert.equal(snapshot(state,0).size,6);
 assert.equal(snapshot(state,0).expansion.owned,false);
 assert.deepEqual(state.position,p(0,0));
 assert.deepEqual(observe(state,0).actions,["walk","wait","inspect","buy"]);
 assert.ok(!observe(state,0).objects.some(o=>o.kind==="oracle"));
});

test("seed identity stays private until maturity and watering and harvesting are authoritative",()=>{
 let state=blankSave();
 state=run(state,"buy",{item:"mystery"});
 assert.deepEqual(state.seedPackets,["turnip","blue-strawberry"]);
 assert.ok(!JSON.stringify(snapshot(state,0)).includes('"crop":"blue-strawberry"'));
 state=walk(state,1,1);
 state=run(state,"plant",{target:p(1,2)});
 state=run(state,"water",{target:p(1,2)},500);
 state=run(state,"harvest",{target:p(1,2)},500+cropMs-1,false);
 assert.equal(state.produce.turnip,0);
 assert.equal(snapshot(state,500+cropMs).plots.find(t=>t.x===1&&t.y===2).stage,"mature");
 state=run(JSON.parse(JSON.stringify(state)),"harvest",{target:p(1,2)},500+cropMs);
 assert.equal(state.produce.turnip,1);
 state=run(state,"harvest",{target:p(1,2)},500+cropMs,false);
 assert.equal(state.produce.turnip,1);
 state=run(state,"plant",{target:p(1,2)});
 state=run(state,"water",{target:p(1,2)},1000);
 assert.equal(snapshot(state,1000+cropMs).plots.find(t=>t.x===1&&t.y===2).crop,null);
 assert.equal(snapshot(state,1000+2*cropMs).plots.find(t=>t.x===1&&t.y===2).crop,"blue-strawberry");
});

test("sapling site chosen by caller survives a reloaded save and changes routing",()=>{
 for(const site of [p(2,2),p(4,4)]){
  let state=walk(blankSave(),site.x,site.y-1);
  state=run(state,"sapling",{target:site});
  const reloaded=JSON.parse(JSON.stringify(state));
  assert.ok(!positioned(reloaded).isWalkable(site));
  assert.ok(snapshot(reloaded,200).plots.some(plot=>plot.crop==="sapling"&&plot.x===site.x&&plot.y===site.y));
  assert.equal(reloaded.saplings,0);
 }
});

test("one sale funds expansion; replay and stale/failed charges cannot duplicate it",()=>{
 let state=walk(blankSave(),1,1);
 state=run(state,"plant",{target:p(1,2)});
 state=run(state,"water",{target:p(1,2)},500);
 state=run(state,"harvest",{target:p(1,2)},500+cropMs);
 state=run(state,"sell",{item:"turnip"});
 assert.equal(state.coins,23);
 state=walk(state,5,2);
 state=run(state,"walk",{target:p(6,2)},100,false);
 const buy=command(state,"unlock",{target:p(6,2)});
 const result=runTurn(state,buy,100,()=>0);
 assert.equal(result.state.coins,1);
 assert.ok(result.trace.input.offeredActions.includes("unlock"));
 assert.deepEqual(result.trace.delta,{coins:-22,water:0,expanded:true});
 assert.equal(result.trace.appliedVersion,result.state.version);
 const persisted=JSON.parse(JSON.stringify(result.state));
 assert.equal(runTurn(persisted,buy,100,()=>0).replayed,true);
 assert.throws(()=>runTurn(persisted,{...buy,id:"duplicate"},100,()=>0),/Stale/);
 assert.throws(()=>runTurn(persisted,{...buy,choice:{name:"wait"}},100,()=>0),/already in use/);
 const later=run(persisted,"unlock",{target:p(6,2)},110,false);
 assert.equal(later.coins,1);
 assert.deepEqual(walk(later,6,2).position,p(6,2));
});

test("recovery cannot mint duplicate free seeds; soil requires tools",()=>{
 let state=blankSave();
 state.coins=0;
 state.seedPackets=[];
 state=run(state,"recover",{});
 state=run(state,"recover",{},100,false);
 assert.equal(state.seedPackets.length,1);
 state=run(state,"prepare",{target:p(0,1)},100,false);
 assert.equal(state.tiles["0,1"],undefined);
 state.coins=30;
 state=run(state,"buy",{item:"shovel"});
 state=run(state,"prepare",{target:p(0,1)});
 state=run(state,"plant",{target:p(0,1)},100,false);
 state=run(state,"buy",{item:"dibber"});
 assert.equal(run(state,"plant",{target:p(0,1)}).seedPackets.length,0);
});

test("brain port receives a redacted observation and has no write access",async()=>{
 let state=blankSave();
 state.seedPackets=["blue-strawberry"];
 const next=await prepareBrainTurn(state,"brain-turn",100,async input=>{
   assert.equal(input.inventory.seedPackets,1);
   assert.ok(!Object.hasOwn(input,"cognitive"));
   input.position.x=99;
   return {name:"wait"};
 });
 assert.deepEqual(state.position,p(0,0));
 assert.equal(next.observationVersion,0);
 assert.equal(runTurn(state,next,100,()=>0).trace.applied,true);
});

test("manual turns are capped; command parser rejects malformed values",()=>{
 const state=blankSave();
 state.turns=Array.from({length:cap},(_,i)=>({id:`old-${i}`}));
 assert.throws(()=>runTurn(state,command(state,"wait"),100,()=>0),/limit reached/);
 assert.throws(()=>parseCommand({...command(state,"walk"),choice:{name:"walk",target:p(1.5,0)}}),/Invalid target/);
});

test("entry isolates writes and audit from the read-only port; save resumes through new instance",async()=>{
 const data=new Map();
 const storage={async get(k){return structuredClone(data.get(k))},async put(k,v){data.set(k,structuredClone(v))},async transaction(fn){return fn(storage)}};
 let instance=new World005Preview({storage});
 const env={W005_LOCAL_TOKEN:"test",GARDEN_PREVIEW:{idFromName(id){assert.equal(id,"world-005-preview:v1");return id;},get(){return instance;}}};
 const read=(path,options)=>worker.fetch(new Request("http://127.0.0.1"+path,options),env);
 const auth={Authorization:"Bearer test"};
 assert.equal((await read("/audit")).status,404);
 assert.equal((await worker.fetch(new Request("https://nimos.garden/snapshot"),env)).status,404);
 assert.equal((await read("/snapshot")).status,200);
 const body=JSON.stringify(command(blankSave(),"walk",{target:p(0,1)}));
 assert.equal((await read("/turn",{method:"POST",body})).status,404);
 assert.equal((await read("/turn",{method:"POST",body,headers:auth})).status,200);
 instance=new World005Preview({storage});
 assert.deepEqual((await (await read("/snapshot")).json()).position,p(0,1));
 const audit=await (await read("/audit",{headers:auth})).json();
 assert.equal(audit.turns[0].outcome,"Walked to destination");
 assert.ok(Object.values(audit.cognitiveEntries).every(x=>x===0));
 assert.equal((await (await read("/turn",{method:"POST",body,headers:auth})).json()).replayed,true);
});
