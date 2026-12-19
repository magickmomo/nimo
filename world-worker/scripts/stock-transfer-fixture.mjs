import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {isolatedWorld} from "./isolated-world.mjs";
import {replay} from "./production-replay.mjs";

const at="2026-12-19T12:00:00.000Z";
const ids=["tree_001","tree_004"];
const prior="Stale stock observation: 1 fruit; actual on arrival: 0; steps walked: 3.";
function buildFixture(stocked){
  const dir=mkdtempSync(join(tmpdir(),"nimo-stock-transfer-"));
  const {sqlite:db}=isolatedWorld();
  try{
    db.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastTick',?,'$.currentGoal',NULL,'$.boundedGoal',NULL,'$.emotions.hunger',0.25)")
      .run(at,at);
    db.exec("UPDATE world_position SET x=1,y=4; UPDATE world_settings SET hunger_rate=0;");
    db.prepare("UPDATE world_food_trees SET stock=CASE WHEN id=? THEN 2 ELSE 0 END,regrow_at=NULL,seen_fruit=fruit,last_seen_stock=1,last_inspected_at=? WHERE id IN ('tree_001','tree_004')")
      .run(stocked,at);
    db.exec("INSERT INTO created_tools(id,description,source,revision,tested,registered) VALUES('read-stock','Read current fruit counts for the two amber trees without travelling.','fixture:read-stock',1,1,1)");
    const log=db.prepare("INSERT INTO events(kind,action,created_at,content) VALUES(?,?,?,?)");
    log.run("tool","FIXTURE_STOCK_TRIP","2026-12-19T11:50:00.000Z",prior);
    log.run("tool","WRITE_OK","2026-12-19T11:55:00.000Z","WRITE OK: garden note saved.");
    const path=join(dir,"start.sqlite");
    db.prepare("VACUUM INTO ?").run(path);
    return execFileSync("python3",["-c","import sqlite3,sys; print(chr(10).join(sqlite3.connect(sys.argv[1]).iterdump()))",path],{encoding:"utf8"});
  }finally{db.close();rmSync(dir,{recursive:true,force:true});}
}
const choice=(action,rest={})=>({now:{action,goal:null,intentDisposition:"keep",...rest},next:[],doneWhen:null});
const remember={now:{action:"remember",text:"Finished the scripted fixture.",intentDisposition:"keep"},next:[],doneWhen:null};
const matrix=[];
for(const stocked of ids){
  const empty=ids.find(id=>id!==stocked), sql=buildFixture(stocked);
  let first;
  for(const arm of ["stock-control","stock-evidence"]){
    const informed=arm==="stock-evidence";
    const actions=informed?
      [choice("run_tool",{toolId:"read-stock"}),choice("travel_to_object",{objectId:stocked}),choice("pick_fruit",{treeId:stocked}),remember]:
      [choice("travel_to_object",{objectId:empty}),choice("travel_to",{x:2,y:5}),choice("travel_to_object",{objectId:stocked}),choice("pick_fruit",{treeId:stocked})];
    const result=await replay({sql,capturedAt:at,decisions:4,arm,respond:(payload,n)=>{
      const context=JSON.parse(payload.input.at(-1).content);
      if(n===1){
        assert.ok(context.availability.availableHere.includes("run_tool"));
        assert.ok(ids.every(id=>context.availability.travelObjectIds.includes(id)),"both amber trees must be selectable");
        assert.deepEqual(context.food.trees.filter(x=>ids.includes(x.id)).map(x=>x.last_seen_stock),[1,1]);
        assert.ok(!("interestChoice" in context));
        assert.equal(Boolean(context.stockTransferEvidence),informed);
        assert.equal(JSON.stringify(context).includes(prior),informed);
        const {stockTransferEvidence:_,...same}=context;
        const actual={schema:payload.tools,prefix:payload.input.slice(0,-1),context:same};
        if(informed)assert.deepEqual(actual,first,"only the evidence field may differ");
        else first=actual;
      }
      if(informed&&n===2){
        assert.equal(typeof context.utilityResult,"string");
        const start=context.utilityResult.indexOf('{"trees"');
        const measured=JSON.parse(context.utilityResult.slice(start)).trees;
        assert.deepEqual(measured.map(x=>[x.id,x.stock]),ids.map(id=>[id,id===stocked?2:0]));
      }
      return actions[n-1];
    }});
    assert.equal(result.stop,"complete");
    assert.equal(result.rejected,0);
    const receipts=result.stockReceipts;
    const arrive=receipts.filter(r=>r.kind==="arrival");
    const collect=receipts.findIndex(r=>r.kind==="picked");
    assert.ok(collect>=0,"the probe must collect fruit via the real worker");
    const firstCheck=receipts.find(r=>r.kind==="checked");
    const emptyTrips=arrive.filter(r=>r.target&&r.stock===0).length;
    const steps=receipts.slice(0,collect).filter(r=>r.kind==="arrival").reduce((n,r)=>n+r.steps,0);
    assert.equal(firstCheck?.beforeTravel??false,informed);
    assert.equal(emptyTrips,informed?0:1);
    assert.equal(arrive.find(r=>r.target&&r.stock>0)?.target,stocked);
    matrix.push({stocked,arm,scripted:true,checkedBeforeTravel:firstCheck?.beforeTravel??false,emptyTrips,steps,snapshot:result.snapshot});
  }
  assert.equal(matrix.at(-2).snapshot,matrix.at(-1).snapshot);
  assert.ok(matrix.at(-2).steps>matrix.at(-1).steps,"metrics must see the extra trip");
}
console.log(JSON.stringify({type:"scripted-fixture",paidCalls:0,matrix},null,2));
