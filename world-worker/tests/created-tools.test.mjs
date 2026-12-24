import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
const {outputFiles}=await build({entryPoints:[new URL("../src/created-tools.ts",import.meta.url).pathname],
  bundle:true,write:false,format:"esm",platform:"node"});
const {worldApiSnapshot,sandboxRun,operateUtility,listUtilities,validateCreatedTool,requestUtilityTest,listDryRunDrafts,utilityPlannerCard}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const now=new Date("2026-12-18T12:00:00Z");
const snapshot=worldApiSnapshot({now,fullness:.74,position:{x:1,y:2},garden:{
  inventory:[{kind:"watering_can",water_units:2,secret:"no"}],capacity:9,inventoryUsed:2,coins:4,
  plots:[{id:"visible",x:1,y:2,stage:"dry",crop:"turnip"},{id:"hidden",x:6,y:6,stage:"ready",crop:"carrot"}]},
  food:{trees:[{id:"known",seen_fruit:"amber",last_seen_stock:1,last_inspected_at:"2026-12-18",stock:99},
    {id:"unknown",seen_fruit:null,last_seen_stock:null,last_inspected_at:null}],inventory:[{fruit:"amber"}]},
  flowers:{inventory:[]},visibleTiles:[{x:2,y:3}],shopInspected:false});
const asModule=source=>"data:text/javascript;base64,"+Buffer.from(source).toString("base64");
// Test controlled source only; production executes exclusively using Worker Loader.
const loader={load(options){
  assert.equal(options.globalOutbound,null);
  assert.deepEqual(options.limits,{cpuMs:10,subRequests:0});
  assert.equal(options.env,undefined);
  return {getEntrypoint:()=>({fetch:async request=>{
    const wrapper=options.modules["index.js"].replace('"./utility.js"',JSON.stringify(asModule(options.modules["utility.js"])));
    return (await import(asModule(wrapper))).default.fetch(request);
  }})};
}};
const save=(source,id="garden-check")=>({name:"manage_tool",operation:"save",toolId:id,description:"Check visible crops",source});
const manage=(operation,id="garden-check")=>({name:"manage_tool",operation,toolId:id,description:null,source:null});
const run=(toolId="garden-check")=>({name:"run_tool",toolId});
const source='export default world => ({dry:world.garden().filter(p=>p.stage==="dry").map(p=>p.id),free:world.inventory().capacity-world.inventory().used})';
test("world projection has no hidden crops, actual tree stock, uninspected coins, or raw fields",()=>{
  assert.equal(snapshot.self.fullness,74);
  assert.deepEqual(snapshot.garden.map(p=>p.id),["visible"]);
  assert.equal(snapshot.trees.length,1);
  assert.equal(snapshot.trees[0].stock,undefined);
  assert.equal(snapshot.inventory.items[0].secret,undefined);
  assert.equal(snapshot.coins,null);
});
test("draft, test, register, invoke, edit invalidation, unregister",async()=>{
  const {DB,sqlite}=isolatedWorld();try{
    const action=call=>operateUtility(DB,loader,call,snapshot,now);
    await action(save(source));assert.deepEqual(await listUtilities(DB),[]);
    await assert.rejects(action(manage("register")),/Test/);
    await assert.rejects(action(run()),/not registered/);
    assert.match(await action(manage("test")),/"dry":\["visible"\],"free":7/);
    await action(manage("register"));assert.equal((await listUtilities(DB))[0].id,"garden-check");
    assert.match(await action(run()),/"free":7/);
    await action(save(source));assert.equal((await listUtilities(DB)).length,0);
    await assert.rejects(action(manage("register")),/Test/);
    await action(manage("test"));await action(manage("register"));await action(manage("unregister"));
    assert.equal((await listUtilities(DB)).length,0);
  }finally{sqlite.close()}
});
test("reject oversized output, async and thrown errors; reserve even failed execution",async()=>{
  for(const bad of ['export default ()=>"x".repeat(1000)','export default async()=>1','export default ()=>{throw Error("private")}']){
    await assert.rejects(sandboxRun(loader,bad,snapshot),/bounded JSON/);
  }
  const {DB,sqlite}=isolatedWorld();try{
    await operateUtility(DB,loader,save('export default ()=>{throw Error("bad")}'),snapshot,now);
    await assert.rejects(operateUtility(DB,loader,manage("test"),snapshot,now),/bounded JSON/);
    assert.equal(sqlite.prepare("SELECT runs FROM created_tool_daily").get().runs,1);
    sqlite.exec("UPDATE created_tool_daily SET runs=20");
    await assert.rejects(operateUtility(DB,loader,manage("test"),snapshot,now),/limit/);
  }finally{sqlite.close()}
});
test("validation rejects invalid identifiers and excessive source",()=>{
  assert.throws(()=>validateCreatedTool(save("x","../../foo")));
  assert.throws(()=>validateCreatedTool(save("x".repeat(4001))));
});

test("dry run records code-test intent without reading source, approving it or spending a run",async()=>{
  const {DB,sqlite}=isolatedWorld();try{
    let reads=0;
    const checkedDb={prepare(sql){
      if(sql.startsWith("SELECT")){reads++;assert.match(sql,/^SELECT (?:revision FROM created_tools WHERE id=\?|id FROM events INDEXED BY events_action_id WHERE action='CREATED_TOOL_TEST_REQUESTED' AND kind='tool' AND content=\? LIMIT 1)$/);}
      return DB.prepare(sql);
    }};
    const result=await requestUtilityTest(checkedDb, save('export default ()=>{throw Error("must not run")}'));
    assert.equal(result.event,"CREATED_TOOL_OK");
    assert.deepEqual(await requestUtilityTest(checkedDb,manage("test")),{
      event:"CREATED_TOOL_TEST_REQUESTED",message:"Test requested for garden-check (revision 1). Code execution is disabled; nothing ran or passed.",
    });
    assert.equal(reads,2);
    assert.equal(sqlite.prepare("SELECT tested+registered AS approvals FROM created_tools").get().approvals,0);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM created_tool_daily").get().n,0);
    await assert.rejects(requestUtilityTest(checkedDb,manage("test","missing")),/not found/);
    for(const call of [manage("register"),manage("unregister"),run()])await assert.rejects(requestUtilityTest(checkedDb,call),/unavailable/);
  }finally{sqlite.close()}
});

test("review stage survives time and is invalidated by a new revision",async()=>{
 const {DB,sqlite}=isolatedWorld();
 try{
  await requestUtilityTest(DB,save(source));
  assert.equal((await listDryRunDrafts(DB))[0].reviewRequested,false);
  const receipt=await requestUtilityTest(DB,manage("test"));
  sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool',?,?,?)").run(receipt.event,receipt.message,"2026-11-01T00:00:00.000Z");
  const card=await utilityPlannerCard(DB,true,true);
  assert.equal(card.existing[0].stage,"awaiting_execution");
  assert.equal(card.existing[0].revision,1);
  assert.equal(JSON.stringify(card).includes(source),false);
  await assert.rejects(requestUtilityTest(DB,manage("test")),/already awaiting execution/);
  await requestUtilityTest(DB,save(source));
  const updated=await utilityPlannerCard(DB,true,true);
  assert.equal(updated.existing[0].stage,"draft_saved");
  assert.equal(updated.existing[0].revision,2);
  assert.equal(await utilityPlannerCard(DB,false,false),undefined);
 }finally{sqlite.close();}
});
