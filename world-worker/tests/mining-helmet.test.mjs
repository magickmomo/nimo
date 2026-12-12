import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const {buyMiningHelmet,inspectVending,vendingSnapshot}=await importTypeScript(new URL("../src/vending.ts",import.meta.url));
const {publicWorldSnapshot}=await importTypeScript(new URL("../src/world/public-snapshot.ts",import.meta.url));
const {gardenSnapshot}=await importTypeScript(new URL("../src/garden.ts",import.meta.url));
const atMachine={x:6,y:3};
const entry=s=>s.items.find(item=>item.id==="mining_helmet");

test("helmet requires proximity, inspection and 50 earned coins",async()=>{
  const {DB,sqlite}=isolatedWorld();
  assert.equal((await vendingSnapshot(DB)).miningHelmetEquipped,false);
  assert.equal(entry(await vendingSnapshot(DB)),undefined);
  await assert.rejects(buyMiningHelmet(DB,{x:1,y:1}),/beside/);
  await assert.rejects(buyMiningHelmet(DB,atMachine),/Inspect/);
  assert.equal(entry(await inspectVending(DB)).price,50);
  sqlite.exec("UPDATE vending_state SET coins=49 WHERE id=1");
  const attempt=await buyMiningHelmet(DB,atMachine);
  assert.equal(attempt.success,false);
  assert.match(attempt.message,/save 1 more/);
  assert.equal((await vendingSnapshot(DB)).coins,49);
  assert.equal((await publicWorldSnapshot(DB)).vending.miningHelmetEquipped,false);
});

test("one atomic 50-coin purchase equips the helmet without a bag slot",async()=>{
  const {DB,sqlite}=isolatedWorld();
  await inspectVending(DB);
  sqlite.exec("UPDATE vending_state SET coins=100 WHERE id=1");
  for(let i=0;i<9;i++)sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('seed_packet')");
  assert.equal((await gardenSnapshot(DB)).inventoryUsed,9);
  assert.equal((await buyMiningHelmet(DB,atMachine)).success,true);
  assert.equal((await gardenSnapshot(DB)).inventoryUsed,9);
  let state=(await publicWorldSnapshot(DB)).vending;
  assert.equal(state.miningHelmetEquipped,true);
  assert.equal(entry(state).available,false);
  assert.equal(state.coins,50);
  assert.equal((await buyMiningHelmet(DB,atMachine)).success,false);
  state=await vendingSnapshot(DB);
  assert.equal(state.coins,50);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM garden_transactions WHERE action='buy_mining_helmet'").get().n,1);
});

test("an intervening spend leaves neither a debit nor equipment",async()=>{
  const {DB,sqlite}=isolatedWorld();
  await inspectVending(DB);
  sqlite.exec("UPDATE vending_state SET coins=50");
  const raced={...DB,batch:statements=>{
    sqlite.exec("UPDATE vending_state SET coins=49");
    return DB.batch(statements);
  }};
  await assert.rejects(buyMiningHelmet(raced,atMachine));
  const state=await vendingSnapshot(DB);
  assert.equal(state.coins,49);
  assert.equal(state.miningHelmetEquipped,false);
});

test("the real vending action offers the helmet while saving and removes it once owned",async t=>{
  const {loadWorldWorker}=await import("../scripts/isolated-world.mjs");
  const {tick}=await loadWorldWorker();
  const {DB,sqlite}=isolatedWorld();
  await inspectVending(DB);
  sqlite.exec("UPDATE world_position SET x=6,y=3; UPDATE vending_state SET coins=49");
  const requests=[];
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
    const payload=JSON.parse(init.body);
    requests.push(payload);
    const name=requests.length<3?"buy_item":"remember";
    return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({
      ...(name==="buy_item"?{itemId:"mining_helmet",goal:null}:{text:"Looking around."}),
      intentDisposition:"keep",
    })}]});
  });
  const env={DB,OPENAI_API_KEY:"local-fixture",COMPACT_CONTEXT:"true"};
  assert.match((await tick(env,true)).toolOutcome,/save 1 more/);
  const itemIds=request=>request.tools.find(tool=>tool.name==="buy_item").parameters.properties.itemId.enum;
  assert.ok(itemIds(requests[0]).includes("mining_helmet"));
  assert.match(requests[0].input,/mining_helmet.*50 coins/);
  const input=requests[0].input;
  const preHelmet=input.replace(/,\["mining_helmet","50 coins","[^"]*"\]/,"");
  const before=JSON.parse(JSON.stringify(requests[0]));
  before.input=preHelmet;
  const offered=itemIds(before);
  offered.splice(offered.indexOf("mining_helmet"),1);
  const delta=JSON.stringify(requests[0]).length-JSON.stringify(before).length;
  assert.ok(delta>0&&delta<160,"stock plus tool option stays compact");
  sqlite.exec("UPDATE vending_state SET coins=50");
  assert.match((await tick(env,true)).toolOutcome,/put on the mining helmet for 50 coins/);
  assert.equal((await publicWorldSnapshot(DB)).vending.coins,0);
  await tick(env,true);
  assert.ok(!itemIds(requests[2]).includes("mining_helmet"));
});
