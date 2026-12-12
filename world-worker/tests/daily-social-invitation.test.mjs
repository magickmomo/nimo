import assert from "node:assert/strict";
import {test} from "node:test";
import {writeFileSync} from "node:fs";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const ordinary=/Optional private draft:/;
const invitation=/Evening invitation: draft one real moment from today/;
const remember=()=>Response.json({output:[{type:"function_call",name:"remember",arguments:JSON.stringify({text:"The garden is quiet.",intentDisposition:"keep"})}]});
const ownerNote=()=>Response.json({output:[{type:"function_call",name:"reply",arguments:JSON.stringify({text:"Hello.",intentDisposition:"keep",replyIntent:null})}]});

async function setup(t,at){
  t.mock.timers.enable({apis:["Date"],now:Date.parse(at)});
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  const {tick,default:worker}=await loadWorldWorker();
  const env={DB,OPENAI_API_KEY:"offline",WORLD_INTERNAL_SECRET:"fixture-internal",COMPACT_CONTEXT:"true",SOCIAL_DRAFTS_ENABLED:"true",ACTION_SEQUENCES:"true",
    STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true"};
  sqlite.exec("UPDATE world SET next_tick='1970-01-01',state=json_set(state,'$.lastTick','1970-01-01')");
  const requests=[];
  let reply=remember;
  t.mock.method(console,"log",()=>{});
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    assert.match(String(url),/^https:\/\/api\.openai\.com\/v1\/responses$/);
    requests.push(JSON.parse(init.body));return reply();
  });
  function time(at){t.mock.timers.setTime(Date.parse(at));}
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  const set=(at,hunger=.25)=>sqlite.prepare("UPDATE world SET next_tick='1970-01-01',state=json_set(state,'$.lastTick',?,'$.emotions.hunger',?)").run(at,hunger);
  return {sqlite,env,tick,worker,requests,state,time,set,response:fn=>reply=fn};
}

test("the first normal eligible evening turn shows the invitation once; skipping does not draft",async t=>{
  const f=await setup(t,"2026-12-09T17:59:00Z");
  f.set("2026-12-09T17:58:20Z");
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.match(f.requests[0].input,ordinary);
  f.time("2026-12-09T18:00:00Z");
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.match(f.requests[1].input,invitation);
  assert.ok(f.requests[1].tools.find(x=>x.name==="draft_social_post"));
  assert.equal(f.state().lastSocialInvitationDay,"2026-12-09");
  const publicResponse=await f.worker.fetch(new Request("https://world.local/snapshot",{headers:{Authorization:"Bearer fixture-internal"}}),f.env,{waitUntil(){}});
  assert.equal(publicResponse.status,200);
  assert.ok(!(await publicResponse.text()).includes("lastSocialInvitationDay"));
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM social_drafts").get().n,0);
  f.time("2026-12-09T18:01:00Z");
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.match(f.requests[2].input,ordinary);
  assert.doesNotMatch(f.requests[2].input,invitation);
  f.time("2026-12-10T18:00:00Z");
  f.set("2026-12-10T17:59:00Z");
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.match(f.requests[3].input,invitation);
  assert.equal(f.state().lastSocialInvitationDay,"2026-12-10");
  if(process.env.NIMO_DRAFT_PROMPT_SAMPLE)writeFileSync(process.env.NIMO_DRAFT_PROMPT_SAMPLE,JSON.stringify(f.requests));
});

test("BST timing, critical needs and a waiting message do not consume the invitation",async t=>{
  const f=await setup(t,"2026-07-01T16:59:00Z"); // 17:59 UK
  f.set("2026-07-01T16:58:20Z");
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.doesNotMatch(f.requests.at(-1).input,invitation);
  f.time("2026-07-01T17:00:00Z"); // 18:00 UK
  f.set("2026-07-01T16:59:20Z",.99);
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.doesNotMatch(f.requests.at(-1).input,invitation);
  assert.equal(f.state().lastSocialInvitationDay,undefined);
  f.sqlite.exec("INSERT INTO events(kind,action,content) VALUES('visitor','VISITOR','Hello Nimo')");
  f.response(ownerNote);
  f.time("2026-07-01T17:01:00Z");
  f.set("2026-07-01T17:00:20Z");
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.deepEqual(f.requests.at(-1).tools.map(x=>x.name),["reply"]);
  assert.equal(f.state().lastSocialInvitationDay,undefined);
  f.response(remember);
  f.time("2026-07-01T17:02:00Z");
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.match(f.requests.at(-1).input,invitation);
  f.time("2026-07-02T21:00:00Z"); // 22:00 UK
  const total=f.requests.length;
  assert.equal((await f.tick(f.env)).status,"sleeping");
  assert.equal(f.requests.length,total);
});

test("a failed provider response does not keep nudging on every tick",async t=>{
  const f=await setup(t,"2026-12-09T19:00:00Z");
  f.set("2026-12-09T18:59:00Z");
  f.response(()=>Response.json({error:{message:"fixture"}},{status:503}));
  assert.equal((await f.tick(f.env)).status,"model_error");
  assert.match(f.requests[0].input,invitation);
  assert.equal(f.state().lastSocialInvitationDay,"2026-12-09");
  f.response(remember);
  f.time("2026-12-09T19:01:00Z");
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.doesNotMatch(f.requests[1].input,invitation);
  assert.equal(f.requests.length,2);
});

test("uses the existing art attachment and admin-only outbox on a fuller evening turn",async t=>{
  const f=await setup(t,"2026-12-09T18:00:00Z");
  f.set("2026-12-09T17:59:00Z");
  f.sqlite.exec(`INSERT INTO nimo_sketchbook(id,purchase_key,owned_at) VALUES(1,'test','2026-12-09');
    INSERT INTO nimo_sketches(title,intention,status,stroke_count,strokes_json) VALUES
      ('Tree','study','finished',1,'[{"points":[[0,0],[8,8]],"color":"#ffffff","width":2}]'),
      ('In progress','study','drawing',1,'[{"points":[[0,0],[8,8]],"color":"#ffffff","width":2}]');
    UPDATE world_position SET x=4,y=6;`);
  const log=f.sqlite.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool','TRAVEL_OK',?,?)");
  for(let i=1;i<=8;i++)log.run(`TRAVEL OK: arrived at (${i}, 3); returned past the grassland on a route between the orchard and the allotment.`,"2026-12-09T17:50:00Z");
  const caption="I sketched the tree by the path today.";
  f.response(()=>Response.json({output:[{type:"function_call",name:"draft_social_post",
    arguments:JSON.stringify({caption,sketchId:1,goal:null,intentDisposition:"keep"})}]}));
  assert.equal((await f.tick(f.env)).status,"ok");
  assert.equal(f.requests.length,1);
  assert.match(f.requests[0].input,invitation);
  assert.deepEqual(f.requests[0].tools.find(x=>x.name==="draft_social_post").parameters.properties.sketchId.anyOf[1].enum,[1]);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM social_drafts").get().n,1);
  if(process.env.NIMO_DRAFT_PROMPT_SAMPLE)writeFileSync(process.env.NIMO_DRAFT_PROMPT_SAMPLE+".rich",JSON.stringify(f.requests));
});

test("normal budget stop never reserves a second call or consumes the invitation",async t=>{
  const f=await setup(t,"2026-12-09T18:00:00Z");
  f.set("2026-12-09T17:59:00Z");
  f.env.API_BUDGET_ENABLED="true";
  f.sqlite.exec("INSERT INTO api_budget_stop(id,reason) VALUES(1,'fixture stop')");
  assert.equal((await f.tick(f.env)).status,"budget_wait");
  assert.equal(f.requests.length,0);
  assert.equal(f.state().lastSocialInvitationDay,undefined);
});
