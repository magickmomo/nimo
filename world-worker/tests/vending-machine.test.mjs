import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {importTypeScript} from "./import-typescript.mjs";
const tickSource=readFileSync(new URL("../src/turn/tick.ts",import.meta.url),"utf8");

const load=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const moduleSource=load("../src/vending.ts");
const vending=await importTypeScript(new URL("../src/vending.ts",import.meta.url));
const {LIVE_GARDEN_LANDMARKS}=await importTypeScript(new URL("../../shared/world-model/live-garden-layout.ts",import.meta.url));
const index=load("../src/turn/execute-action.ts");
const schema=load("../schema.sql");
const actionMenu=load("../src/action-menu.ts");
const decision=load("../src/decision-schema.ts");

test("machine is a blocking world object with reachable adjacent access",()=>{
  const {id,x,y,kind}=LIVE_GARDEN_LANDMARKS.VM;
  assert.equal(id,vending.VENDING_MACHINE_ID);
  assert.equal(kind,"machine");
  assert.equal(vending.isAdjacentToVending({x:x-1,y}),true);
  assert.equal(vending.isAdjacentToVending({x,y:y-1}),true);
  assert.equal(vending.isAdjacentToVending({x,y}),false);
  assert.equal(vending.isAdjacentToVending({x:x+1,y:y+1}),false);
});
test("catalog is finite and never invents coins or purchased items",()=>{
  assert.deepEqual(vending.VENDING_ITEMS.filter(item=>item.id.includes("seed")).map(item=>[item.id,item.price]),[["seed_packet",2],["carrot_seeds",3],["tomato_seeds",4]]);
  assert.equal(vending.vendingItem("sketchpad")?.price,3);
  assert.equal(vending.vendingItem("gold"),undefined);
  assert.match(schema,/INSERT OR IGNORE INTO vending_state\(id,coins\) VALUES\(1,0\)/);
  assert.match(moduleSource,/PURCHASE FAILED/);
  assert.equal(vending.vendingItem("mystery_box")?.available,false);
  assert.match(tickSource,/vending.items.filter\(item=>item.available && \(item.id!=="sketchpad"\|\|!sketchbook.owned\)\)/);
  assert.match(moduleSource,/PURCHASE UNAVAILABLE/);
  assert.doesNotMatch(moduleSource,/UPDATE vending_state SET coins=coins\+/);
});
test("purchase action is only available after inspection and when adjacent",()=>{
  assert.match(actionMenu,/vending\.adjacent&&vending\.inspected/);
  assert.match(actionMenu,/vendingItemIds\.length\)tools\.push\("buy_item"\)/);
  assert.match(index,/menu\.vendingItemIds\.includes\(call\.itemId\)/);
  assert.match(index,/inspectVending\(env\.DB\)/);
  assert.match(decision,/Unknown vending item/);
});
test("blocked purchases are idempotent, logged and evaluated",()=>{
  assert.match(schema,/source_key TEXT NOT NULL UNIQUE/);
  assert.match(moduleSource,/SELECT id,success,message FROM vending_attempts WHERE source_key=\?/);
  assert.match(moduleSource,/INSERT OR IGNORE INTO vending_attempts/);
  assert.match(index,/PURCHASE_FAILED/);
  assert.match(index,/type:"purchase_blocked"/);
  assert.match(load("../src/journal/export-ledger.ts"),/vendingAttempts/);
});

test("Nimo is not told about undiscovered vending machine",()=>{
  const model=load("../src/decision/decide.ts");
  assert.doesNotMatch(model,/A vending machine, if found/);
  assert.match(model,/perception\.visibleObjects\.some\(o=>o\.id===vending\.machineId\)/);
  assert.match(model,/vending\.inspected\?\{coins:vending\.coins,inspected:true,items:compact\?vending\.items/);
  assert.doesNotMatch(model,/workspace, food, vending:\{machineId:vending\.machineId/);
});
