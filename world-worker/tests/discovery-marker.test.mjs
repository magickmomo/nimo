import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const privateNote="A quiet clearing where the meadow opens.";
const unknownId="99999999-9999-4999-a999-999999999999";
const stubs=(name,args={})=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({
  ...args,goal:null,intentDisposition:"keep",
})}]});
async function fixture(t){
 const {DB,sqlite}=isolatedWorld();
 t.after(()=>sqlite.close());
 const {tick,default:worker}=await loadWorldWorker();
 const env={DB,WORLD_INTERNAL_SECRET:"test-only",OPENAI_API_KEY:"offline",DISCOVERY_MARKER_ENABLED:"true",COMPACT_CONTEXT:"true"};
 const req=(path,{owner=true,review,id}={})=>worker.fetch(new Request("https://world.test"+path,{
   headers:owner?{Authorization:"Bearer test-only"}:{},
   ...(review?{method:"POST",body:JSON.stringify({id,review})}:{}),
 }),env,{waitUntil(){}});
 return {DB,sqlite,tick,env,req};
}

test("owner approval places exactly one proposed marker, with durable public and model feedback",async t=>{
 const {sqlite,tick,env,req}=await fixture(t);
 const audit=[];
 env.ARCHIVES={put:async (key,value)=>{if(key.startsWith("decision-context/"))audit.push(JSON.parse(value));}};
 let choice="propose_discovery_marker";
 let payload;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   payload=JSON.parse(init.body);
   return choice==="propose_discovery_marker"?stubs(choice,{note:privateNote})
    :choice==="inspect_discovery_marker"?stubs(choice)
    :choice==="travel_to"?stubs(choice,{x:5,y:5}):stubs("remember",{text:"Looking at the grass"});
 });
 assert.match((await tick(env,true)).toolOutcome,/Nothing was placed/);
 assert.ok(payload.tools.some(x=>x.name==="propose_discovery_marker"));
 assert.ok(!JSON.stringify(audit[0].outcome).includes(privateNote));
 assert.ok(!JSON.stringify(sqlite.prepare("SELECT content FROM events").all()).includes(privateNote));
 const unauthorized=await req("/discovery-marker",{owner:false});
 assert.equal(unauthorized.status,401);
 const ledger=await (await req("/discovery-marker")).json();
 assert.equal(ledger.proposal.note,privateNote);
 assert.deepEqual([ledger.proposal.x,ledger.proposal.y],[4,4]);
 const pendingPublic=await (await req("/snapshot")).json();
 assert.equal(pendingPublic.discoveryMarker,null);
 assert.ok(!JSON.stringify(pendingPublic).includes(privateNote));
 assert.equal((await req("/discovery-marker",{review:"approve",id:unknownId})).status,409);
 const good=await req("/discovery-marker",{review:"approve",id:ledger.proposal.id});
 assert.equal(good.status,200);
 assert.equal((await req("/discovery-marker",{review:"approve",id:ledger.proposal.id})).status,409);
 const pub=await (await req("/snapshot")).json();
 assert.deepEqual([pub.discoveryMarker.x,pub.discoveryMarker.y,pub.discoveryMarker.note],[4,4,privateNote]);
 assert.equal(pub.discoveryMarker.proposal_id,undefined);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='DISCOVERY_MARKER_PLACED'").get().n,1);
 // The marker remains walkable and can be deliberately revisited.
 sqlite.exec("UPDATE world_position SET x=1,y=0 WHERE id=1");
 choice="travel_to"; await tick(env,true);
 assert.ok(!payload.tools.some(x=>x.name==="inspect_discovery_marker"));
 assert.match(payload.input,/"discoveryMarker":\{"status":"placed","at":\{"x":5,"y":5/);
 const positions=sqlite.prepare("SELECT x,y FROM world_position WHERE id=1").get();
 assert.deepEqual([positions.x,positions.y],[4,4]);
 choice="inspect_discovery_marker";
 assert.match((await tick(env,true)).toolOutcome,/Small stone cairn at \(5, 5\)/);
 assert.ok(payload.tools.some(x=>x.name==="inspect_discovery_marker"));
 assert.ok(!payload.tools.some(x=>x.name==="propose_discovery_marker"));
});

test("declining leaves no public marker and does not allow stale approval of a new proposal",async t=>{
 const {tick,env,req}=await fixture(t);
 const payloads=[];
 t.mock.method(globalThis,"fetch",async(_url,init)=>{
   const p=JSON.parse(init.body); payloads.push(p);
   return p.tools.some(x=>x.name==="propose_discovery_marker")
     ?stubs("propose_discovery_marker",{note:privateNote}) : stubs("remember",{text:"Looking around"});
 });
 await tick(env,true);
 const one=(await (await req("/discovery-marker")).json()).proposal;
 assert.equal((await req("/discovery-marker",{review:"approve",id:one.id,owner:false})).status,401);
 await tick(env,true);
 assert.ok(!payloads.at(-1).tools.some(x=>x.name==="propose_discovery_marker"));
 assert.match(payloads.at(-1).input,/awaiting_approval/);
 assert.equal((await req("/discovery-marker",{review:"decline",id:one.id})).status,200);
 assert.equal((await (await req("/snapshot")).json()).discoveryMarker,null);
 await tick(env,true);
 const two=(await (await req("/discovery-marker")).json()).proposal;
 assert.notEqual(two.id,one.id);
 assert.equal((await req("/discovery-marker",{review:"approve",id:one.id})).status,409);
});

test("flag-off world and unvisited, occupied, or overlong proposals cannot place a marker",async t=>{
 const {sqlite,tick,env,req}=await fixture(t);
 let offered=false, note=privateNote;
 t.mock.method(globalThis,"fetch",async (_url,opts)=>{
   offered=JSON.parse(opts.body).tools.some(x=>x.name==="propose_discovery_marker");
   return stubs("propose_discovery_marker",{note});
 });
 await tick({...env,DISCOVERY_MARKER_ENABLED:"false"},true);
 assert.equal(offered,false);
 // A fake reply bypassing the menu still does not succeed.
 sqlite.exec("UPDATE world_position SET x=0,y=0 WHERE id=1; DELETE FROM world_visited WHERE x=0 AND y=0");
 const unvisited=await tick(env,true);
 assert.match(unvisited.toolOutcome,/not available/);
 sqlite.exec("UPDATE world_position SET x=1,y=1 WHERE id=1");
 await tick(env,true);
 assert.equal(offered,false);
 sqlite.exec("UPDATE world_position SET x=4,y=4 WHERE id=1");
 note="a".repeat(181);
 assert.equal((await tick(env,true)).status,"model_error");
 assert.equal((await (await req("/discovery-marker")).json()).proposal,null);
});
