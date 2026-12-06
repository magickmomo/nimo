import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript} from "./import-typescript.mjs";

const {blankSave,cropMs,cap}=await importTypeScript(new URL("../src/world-005/state.ts",import.meta.url));
const {runTurn,parseCommand,prepareBrainTurn}=await importTypeScript(new URL("../src/world-005/turn.ts",import.meta.url));
const {snapshot,observe,positioned}=await importTypeScript(new URL("../src/world-005/observation.ts",import.meta.url));
const {loadGardenSave}=await importTypeScript(new URL("../src/world-005/layout-save.ts",import.meta.url));
const {gardenBorder}=await importTypeScript(new URL("../../shared/world-model/world-005-view.ts",import.meta.url));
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
 assert.deepEqual(state.position,p(3,2));
 assert.deepEqual(observe(state,0).actions,["walk","wait"]);
 assert.ok(!observe(state,0).objects.some(o=>o.kind==="oracle"));
});

test("seed identity stays private until maturity and watering and harvesting are authoritative",()=>{
 let state=walk(blankSave(),2,1);
 state=run(state,"buy",{item:"mystery"});
 assert.deepEqual(state.seedPackets,["turnip","blue-strawberry"]);
 assert.ok(!JSON.stringify(snapshot(state,0)).includes('"crop":"blue-strawberry"'));
 state=walk(state,3,3);
 state=run(state,"plant",{target:p(4,3)});
 state=run(state,"water",{target:p(4,3)},500);
 state=run(state,"harvest",{target:p(4,3)},500+cropMs-1,false);
 assert.equal(state.produce.turnip,0);
 assert.equal(snapshot(state,500+cropMs).plots.find(t=>t.x===4&&t.y===3).stage,"mature");
 state=run(JSON.parse(JSON.stringify(state)),"harvest",{target:p(4,3)},500+cropMs);
 assert.equal(state.produce.turnip,1);
 state=run(state,"harvest",{target:p(4,3)},500+cropMs,false);
 assert.equal(state.produce.turnip,1);
 state=run(state,"plant",{target:p(4,3)});
 state=run(state,"water",{target:p(4,3)},1000);
 assert.equal(snapshot(state,1000+cropMs).plots.find(t=>t.x===4&&t.y===3).crop,null);
 assert.equal(snapshot(state,1000+2*cropMs).plots.find(t=>t.x===4&&t.y===3).crop,"blue-strawberry");
});

test("sapling site chosen by caller survives a reloaded save and changes routing",()=>{
 for(const site of [p(0,3),p(3,0)]){
  let state=walk(blankSave(),site.x,site.y+1);
  state=run(state,"sapling",{target:site});
  const reloaded=JSON.parse(JSON.stringify(state));
  assert.ok(!positioned(reloaded).isWalkable(site));
  assert.ok(snapshot(reloaded,200).plots.some(plot=>plot.crop==="sapling"&&plot.x===site.x&&plot.y===site.y));
  assert.equal(reloaded.saplings,0);
 }
});

test("one sale funds expansion; replay and stale/failed charges cannot duplicate it",()=>{
 let state=walk(blankSave(),3,3);
 state=run(state,"plant",{target:p(4,3)});
 state=run(state,"water",{target:p(4,3)},500);
 state=run(state,"harvest",{target:p(4,3)},500+cropMs);
 state=walk(state,2,1);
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
 let state=walk(blankSave(),2,1);
 state.coins=0;
 state.seedPackets=[];
 state=run(state,"recover",{});
 state=run(state,"recover",{},100,false);
 assert.equal(state.seedPackets.length,1);
 state=run(state,"prepare",{target:p(3,1)},100,false);
 assert.equal(state.tiles["3,1"],undefined);
 state.coins=30;
 state=run(state,"buy",{item:"shovel"});
 state=run(state,"prepare",{target:p(3,1)});
 state=run(state,"plant",{target:p(3,1)},100,false);
 state=run(state,"buy",{item:"dibber"});
 assert.equal(run(state,"plant",{target:p(3,1)}).seedPackets.length,0);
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
 assert.deepEqual(state.position,p(3,2));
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
 const body=JSON.stringify(command(blankSave(),"walk",{target:p(2,4)}));
 assert.equal((await read("/turn",{method:"POST",body})).status,404);
 assert.equal((await read("/turn",{method:"POST",body,headers:auth})).status,200);
 instance=new World005Preview({storage});
 assert.deepEqual((await (await read("/snapshot")).json()).position,p(2,4));
 const audit=await (await read("/audit",{headers:auth})).json();
 assert.equal(audit.turns[0].outcome,"Walked to destination");
 assert.ok(Object.values(audit.cognitiveEntries).every(x=>x===0));
 assert.equal((await (await read("/turn",{method:"POST",body,headers:auth})).json()).replayed,true);
});

test("reference has a six-by-six garden with locked rim and a real shop footprint",()=>{
 const state=blankSave();
 const view=snapshot(state,0);
 assert.deepEqual(view.plots.map(({x,y})=>[x,y]),[[4,3],[5,3],[4,4],[5,4]]);
 assert.deepEqual(view.objects.filter(o=>["shop","bench","fruit-tree"].includes(o.id)).map(o=>[o.id,o.x,o.y]),[
   ["shop",0,0],["bench",5,0],["fruit-tree",0,5],
 ]);
 const rim=gardenBorder(view.size);
 assert.equal(rim.length,28);
 assert.equal(new Set(rim.map(t=>t.x+","+t.y)).size,28);
 for(const t of rim) assert.equal(positioned(state).isWalkable(t),false);
 assert.equal(positioned(state).objectAt(p(1,1))?.id,"shop");
 const adjacent=walk(state,2,1);
 assert.ok(observe(adjacent,100).actions.includes("buy"));
 assert.equal(run(adjacent,"buy",{item:"seed"}).coins,18);
});

test("existing preview saves keep their crops, sapling, unlocked land and history",()=>{
 const old={...blankSave(),layoutRevision:undefined,version:17,coins:12,position:p(0,0),expanded:true};
 const crop={crop:"turnip",plantedAt:500,readyAt:500+cropMs};
 const tree={crop:"sapling",plantedAt:900,readyAt:600_000};
 old.tiles={"1,2":{plant:crop},"4,4":{plant:tree},"5,5":{plant:null}};
 old.cognitive.intention="Grow something";
 old.turns=[{id:"old-turn",appliedVersion:17,route:[p(1,0),p(0,0)]}];
 const resumed=loadGardenSave(old);
 assert.deepEqual(resumed.position,p(3,2));
 assert.deepEqual(resumed.tiles["4,3"].plant,crop);
 assert.deepEqual(resumed.tiles["0,3"].plant,tree);
 assert.equal(resumed.expanded,true);
 assert.equal(resumed.coins,12);
 assert.equal(resumed.cognitive.intention,"Grow something");
 assert.equal(resumed.turns[0].id,"old-turn");
 assert.deepEqual(snapshot(resumed,0).lastRoute,[]);
 assert.equal(loadGardenSave(resumed),resumed);
});

 test("revision 4 separates fixtures by at least one tile and preserves revision 2 crops",()=>{
 const view=snapshot(blankSave(),0);
 const cells=o=>Array.from({length:(o.footprint?.width??1)*(o.footprint?.height??1)},(_,i)=>p(o.x+i%(o.footprint?.width??1),o.y+Math.floor(i/(o.footprint?.width??1))));
 for(let i=0;i<view.objects.length;i++)for(let j=i+1;j<view.objects.length;j++)for(const a of cells(view.objects[i]))for(const b of cells(view.objects[j]))assert.ok(Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))>=2);
 const old={...blankSave(),layoutRevision:2,tiles:{"3,3":{plant:{crop:"turnip",plantedAt:0,readyAt:500}},"4,3":{plant:null},"3,4":{plant:null},"4,4":{plant:null}}};
 assert.equal(loadGardenSave(old).tiles["4,3"].plant.crop,"turnip");
 });

test("moving the well preserves revision 3 plots and relocates Nimo if occupied",()=>{
 const old={...blankSave(),layoutRevision:3,position:p(2,3)};
 const crop={crop:"turnip",plantedAt:0,readyAt:500};
 old.tiles["4,3"]={plant:crop};
 const resumed=loadGardenSave(old);
 assert.deepEqual(resumed.position,p(3,2));
 assert.deepEqual(resumed.tiles["4,3"].plant,crop);
 assert.equal(positioned(resumed).objectAt(p(2,3))?.id,"well");
 assert.ok(positioned(resumed).isWalkable(resumed.position));
});
