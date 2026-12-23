import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const {tick}=await loadWorldWorker();
const call=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
const fixture=t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  sqlite.exec("UPDATE world_position SET x=11,y=5; INSERT INTO garden_inventory(kind) VALUES ('crop'),('crop'),('crop')");
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  const bag=()=>sqlite.prepare("SELECT count(*) n FROM garden_inventory WHERE kind='crop'").get().n;
  const coins=()=>sqlite.prepare("SELECT coins FROM vending_state WHERE id=1").get().coins;
  const position=()=>sqlite.prepare("SELECT x,y FROM world_position WHERE id=1").get();
  const requests=[];
  let reply=()=>call("sell_item",{item:"crop",goal:"Sell a crop",intentDisposition:"keep"});
  t.mock.method(globalThis,"fetch",async(_,init)=>{requests.push(JSON.parse(init.body));return reply();});
  const go=()=>tick({DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",ACTION_SEQUENCES:"true",BOUNDED_GOALS:"true"},true);
  return {DB,sqlite,state,bag,coins,position,requests,go,answer:fn=>{reply=fn}};
};

test("quantity modal rejects travel and out-of-range choices, preserving quote until confirmed",async t=>{
  const f=fixture(t);
  assert.match((await f.go()).toolOutcome,/Nothing sold yet/);
  const before=f.position(),quote=f.state().saleQuote;
  assert.equal(quote.max,3);
  // A stale queue may not execute another action instead of resolving the sale.
  const queue={remaining:[{name:"travel_to",x:1,y:1}],expiresAt:Date.now()+300000,criticalAtStart:false};
  f.sqlite.prepare("UPDATE world SET state=json_set(state,'$.actionSequence',json(?))").run(JSON.stringify(queue));
  f.answer(()=>call("travel_to",{x:1,y:1}));
  assert.equal((await f.go()).status,"model_error");
  assert.deepEqual(f.position(),before);assert.deepEqual(f.state().saleQuote,quote);
  assert.deepEqual(f.requests[1].tools.map(t=>t.name),["resolve_action"]);
  assert.deepEqual(f.requests[1].tools[0].parameters.properties.choice.enum,["1","2","3","cancel"]);
  f.answer(()=>call("resolve_action",{choice:"4"}));
  assert.equal((await f.go()).status,"model_error");
  assert.deepEqual(f.state().saleQuote,quote);assert.equal(f.bag(),3);assert.equal(f.coins(),0);
  f.answer(()=>call("resolve_action",{choice:"2"}));
  assert.match((await f.go()).toolOutcome,/Sold 2 × turnip/);
  assert.equal(f.state().saleQuote,undefined);assert.equal(f.bag(),1);assert.equal(f.coins(),6);
  assert.equal(f.requests.length,4);
});

test("stock changes revalidate quantity; one remaining item still needs explicit confirmation",async t=>{
  const f=fixture(t);
  assert.match((await f.go()).toolOutcome,/Nothing sold yet/);
  f.sqlite.exec("DELETE FROM garden_inventory WHERE kind='crop' AND id NOT IN (SELECT min(id) FROM garden_inventory WHERE kind='crop')");
  f.answer(()=>call("resolve_action",{choice:"cancel"}));
  assert.match((await f.go()).toolOutcome,/Sale cancelled/);
  assert.deepEqual(f.requests[1].tools[0].parameters.properties.choice.enum,["1","cancel"]);
  assert.equal(f.bag(),1);assert.equal(f.coins(),0);
  assert.equal(f.state().saleQuote,undefined);
});

test("no sale before the quote is confirmed; an unavailable quote closes explicitly",async t=>{
  const f=fixture(t);
  await f.go();
  f.sqlite.exec("DELETE FROM garden_inventory WHERE kind='crop'");
  assert.match((await f.go()).toolOutcome,/quote is no longer available/);
  assert.equal(f.requests.length,1);assert.equal(f.coins(),0);
  assert.equal(f.state().saleQuote,undefined);
});

test("confirmed modal sale closes existing bounded goal by committed receipt",async t=>{
  const f=fixture(t);
  await f.go();
  const goal="Sell a crop";
  const bounded={goal,contract:{outcomes:["sell"],targets:["crop"],stopAfter:3,at:null},evidence:[],withoutProgress:2};
  f.sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.boundedGoal',json(?))").run(goal,JSON.stringify(bounded));
  f.answer(()=>call("resolve_action",{choice:"1"}));
  assert.match((await f.go()).toolOutcome,/Sold 1 × turnip/);
  const state=f.state();
  assert.equal(state.currentGoal,null);
  assert.equal(state.lastBoundedGoal.status,"completed");
  assert.equal(state.lastBoundedGoal.evidence[0],f.sqlite.prepare("SELECT id FROM events WHERE action='SELL_ITEM_OK'").get().id);
});

test("a visitor reply does not silently abandon a pending sale",async t=>{
  const f=fixture(t);
  await f.go();
  const quote=f.state().saleQuote,before=f.position();
  f.sqlite.exec("INSERT INTO events(kind,content,action) VALUES ('visitor','Hello','MESSAGE')");
  f.answer(()=>call("reply",{text:"Hello.",replyIntent:null,intentDisposition:"keep"}));
  assert.equal((await f.go()).action,"REPLY");
  assert.deepEqual(f.state().saleQuote,quote);assert.deepEqual(f.position(),before);
  f.answer(()=>call("resolve_action",{choice:"1"}));
  assert.match((await f.go()).toolOutcome,/Sold 1 × turnip/);
});

test("critical fullness can be addressed by cancelling, without reopening the normal menu",async t=>{
  const f=fixture(t);
  await f.go();
  f.sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.99)");
  f.answer(()=>call("resolve_action",{choice:"cancel"}));
  assert.match((await f.go()).toolOutcome,/Sale cancelled/);
  assert.deepEqual(f.requests[1].tools.map(t=>t.name),["resolve_action"]);
  assert.match(f.requests[1].input,/Fullness is critical/);
  assert.equal(f.bag(),3);assert.equal(f.coins(),0);
});
