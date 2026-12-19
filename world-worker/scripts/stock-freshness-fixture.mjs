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
const action=(kind,params={})=>({now:{action:kind,goal:null,intentDisposition:"keep",...params},next:[],doneWhen:null});
const check=action("run_tool",{toolId:"read-stock"});
const wait={now:{action:"remember",text:"Scripted fixture.",intentDisposition:"keep"},next:[],doneWhen:null};
const matrix=[];
for(const label of ["reuse-and-observe-pick","expires-and-refreshes"]){
  const bits=[];
  let original, refreshed=false, moved=false, picked=false;
  const expiring=label==="expires-and-refreshes";
  const result=await replay({sql:buildFixture(ids[0]),capturedAt:at,arm:"stock-freshness",decisions:8,
    ...(expiring?{stockFlip:{stocked:ids[1],afterSeconds:60}}:{}),
    respond:(p,n)=>{
      const c=JSON.parse(p.input.at(-1).content),k=c.stockKnowledge;
      bits.push(k?[n,k.status,k.ageSeconds,k.reason,k.trees.map(t=>t.stock)]:[n,"missing"]);
      assert.ok(c.availability.availableHere.includes("run_tool"));
      if(n===1){assert.equal(k,undefined);return check;}
      if(n===2){
        assert.equal(k.status,"recent");
        assert.equal(k.liveChangesUnknown,true);
        assert.deepEqual(k.trees.map(t=>t.stock),[2,0]);
        original=k.observedAt;
        return expiring?check:wait;
      }
      if(n===3){
        assert.equal(k.observedAt,original);
        assert.equal(k.status,"recent");
        assert.deepEqual(k.trees.map(t=>t.stock),[2,0]);
        return check;
      }
      if(expiring){
        if(!refreshed){
          assert.equal(k.observedAt,original,"reused reads never reset age");
          if(k.status!=="stale")return wait;
          assert.equal(k.reason,"expired");
          refreshed=true;
          return check;
        }
        if(!moved){
          assert.notEqual(k.observedAt,original);
          assert.deepEqual(k.trees.map(t=>t.stock),[0,2]);
          moved=true;
          return action("travel_to_object",{objectId:ids[1]});
        }
        if(!picked){picked=true;return action("pick_fruit",{treeId:ids[1]});}
        return wait;
      }
      if(n===4){
        assert.equal(k.observedAt,original,"reuse does not reset age");
        assert.equal(k.status,"recent");
        return action("travel_to_object",{objectId:ids[0]});
      }
      if(n===5)return action("pick_fruit",{treeId:ids[0]});
      if(n===6){
        assert.equal(k.status,"stale");
        assert.equal(k.reason,"picked","a real pick supersedes the old reading");
        return check;
      }
      assert.notEqual(k.observedAt,original);
      assert.deepEqual(k.trees.map(t=>t.stock),[1,0]);
      return wait;
    }});
  assert.equal(result.stop,"complete");
  assert.equal(result.rejected,0);
  assert.equal(result.checks,2,"initial and fresh sensor reads only");
  assert.equal(result.stockReceipts.filter(r=>r.kind==="reused").length,expiring?2:1);
  assert.equal(result.stockReceipts.filter(r=>r.kind==="picked").length,1);
  assert.equal(result.stockReceipts.filter(r=>r.kind==="arrival"&&r.stock===0).length,0);
  matrix.push({label,reads:result.checks,reuses:result.stockReceipts.filter(r=>r.kind==="reused").length,knowledge:bits,receipts:result.stockReceipts});
}
console.log(JSON.stringify({mode:"scripted",paidCalls:0,matrix},null,2));
