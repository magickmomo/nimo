import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

test("the authored journal seeks by action, shows older writing, and paginates around private and activity events",async t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  const {default:worker}=await loadWorldWorker();
  const until=new Date().toISOString();
  const older=new Date(Date.now()-5*86400000).toISOString();
  const later=new Date(Date.now()+86400000).toISOString();
  const add=sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES(?,?,?,?)");
  for(let i=0;i<35;i++)add.run("thought","WRITE_JOURNAL",`Entry ${i}`,older);
  add.run("thought","THINK","Ordinary thinking",until);
  add.run("tool","TRAVEL_OK","Ordinary travel",until);
  add.run("visitor","WRITE_JOURNAL","Private visitor text",until);
  add.run("thought","WRITE_JOURNAL","After cutoff",later);

  const plans=[];
  const env={DB:{...DB,prepare(sql){
    const statement=DB.prepare(sql);
    if(!sql.includes("events_action_id"))return statement;
    return {...statement,bind(...args){
      plans.push(sqlite.prepare("EXPLAIN QUERY PLAN "+sql).all(...args).map(x=>x.detail).join(" "));
      return statement.bind(...args);
    }};
  }},WORLD_INTERNAL_SECRET:"test-journal"};
  const get=(query,auth=true)=>worker.fetch(new Request("https://world.local/journal?"+query,
    {headers:auth?{Authorization:"Bearer test-journal"}:{}}),env,{});
  const query=new URLSearchParams({view:"writing",until});
  assert.equal((await get(query,false)).status,401);
  const first=await (await get(query)).json();
  assert.equal(first.view,"writing");
  assert.equal(first.entries.length,30);
  assert.equal(first.entries[0].content,"Entry 34");
  assert.deepEqual(Object.keys(first.entries[0]),["id","created_at","content"]);
  assert.equal(first.hasMore,true);
  assert.equal(first.until,until);
  query.set("before",String(first.nextCursor));
  const next=await (await get(query)).json();
  assert.deepEqual(next.entries.map(entry=>entry.content),["Entry 4","Entry 3","Entry 2","Entry 1","Entry 0"]);
  assert.equal(next.hasMore,false);
  assert.ok(plans.every(plan=>/SEARCH events USING INDEX events_action_id/.test(plan)),plans.join("\n"));
  assert.ok(plans.every(plan=>!plan.includes("TEMP B-TREE")));
  const unchanged=await (await get(new URLSearchParams({window:"1h",until}))).json();
  assert.ok(unchanged.events.some(event=>event.action==="THINK"));
  assert.ok(unchanged.events.some(event=>event.action==="TRAVEL_OK"));
  assert.ok(!unchanged.events.some(event=>event.kind==="visitor"));
  assert.equal((await get("view=unexpected")).status,400);
});
