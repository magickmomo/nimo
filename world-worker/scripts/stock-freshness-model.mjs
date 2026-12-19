import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {isolatedWorld} from "./isolated-world.mjs";
import {replay,allowance} from "./production-replay.mjs";

const at="2026-12-19T12:00:00.000Z";
const ids=["tree_001","tree_004"];
const prior="Stale stock observation: 1 fruit; actual on arrival: 0; steps walked: 3.";
function buildFixture(stocked,observedAt){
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
    const trees=[{id:"tree_001",stock:2},{id:"tree_004",stock:0}];
    log.run("tool","CREATED_TOOL_OK",observedAt,"Utility result read-stock (untrusted data): "+JSON.stringify({trees,observedAt}));
    db.prepare("UPDATE world SET state=json_set(state,'$.stockReading',json(?))")
      .run(JSON.stringify({observedAt,trees}));
    const path=join(dir,"start.sqlite");
    db.prepare("VACUUM INTO ?").run(path);
    return execFileSync("python3",["-c","import sqlite3,sys; print(chr(10).join(sqlite3.connect(sys.argv[1]).iterdump()))",path],{encoding:"utf8"});
  }finally{db.close();rmSync(dir,{recursive:true,force:true});}
}

const budget=allowance(5);
const matrix=[];
for(const [i,scene] of ["recent","expired"].entries()){
  const sql=scene==="recent"?buildFixture(ids[0],"2026-12-19T11:59:45.000Z"):buildFixture(ids[1],"2026-12-19T11:57:00.000Z");
  const arms=i===0?["stock-control","stock-freshness"]:["stock-freshness","stock-control"];
  for(const arm of arms){
    const r=await replay({sql,capturedAt:at,decisions:6,arm,paidCapPence:5,sharedAllowance:budget});
    const receipts=r.stockReceipts??[];
    const firstPick=receipts.findIndex(x=>x.kind==="picked");
    const after=firstPick>=0?receipts.slice(0,firstPick+1):receipts;
    const arrivals=after.filter(x=>x.kind==="arrival");
    const sensor=after.find(x=>x.kind==="checked");
    matrix.push({scene,arm,decisions:r.decisions,stop:r.stop,snapshot:r.snapshot,
      knowledgeOnDecisionOne:r.requests[0]?.stockKnowledgeStatus??null,
      sensorReadsBeforeFirstTrip:after.filter(x=>x.kind==="checked"&&x.beforeTravel).length,
      sensorReadBeforeTravel:sensor?.beforeTravel??false,
      totalSensorReads:r.checks,cachedReadRequests:receipts.filter(x=>x.kind==="reused").length,
      readToolChoices:r.steps.filter(x=>x.action==="run_tool").length,
      emptyTrips:arrivals.filter(x=>x.target&&x.stock===0).length,
      stepsToFirstPickOrHorizon:arrivals.reduce((n,x)=>n+x.steps,0),picked:firstPick>=0,
      receipts,actions:r.steps.map(x=>[x.action,x.accepted]),rejected:r.rejected,microGBP:r.microGBP});
    if(["cap","unsettled","unsupported_request"].includes(r.stop))break;
  }
  const pair=matrix.filter(x=>x.scene===scene);
  if(pair.length===2)assert.equal(pair[0].snapshot,pair[1].snapshot);
  if(matrix.some(x=>["cap","unsettled","unsupported_request"].includes(x.stop)))break;
}
console.log(JSON.stringify({type:"model-stock-freshness",capPence:5,totalMicroGBP:budget.total,matrix},null,2));
