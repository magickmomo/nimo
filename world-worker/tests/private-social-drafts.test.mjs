import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const responses=(name,args)=>Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
const caption="Private draft canary: the grass grew a shade greener.";
const select=(overrides={})=>responses("draft_social_post",{caption,sketchId:1,goal:caption,intentDisposition:"complete",...overrides});

test("Nimo can save a private illustrated draft but cannot disclose it in traces or write a second one",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const {tick,default:worker}=await loadWorldWorker();
  const requests=[], audits=[], logs=[];
  t.mock.method(console,"log",(...args)=>logs.push(args));
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    assert.match(String(url),/^https:\/\/api\.openai\.com\//);
    requests.push(JSON.parse(init.body));
    return select();
  });
  sqlite.exec(`INSERT INTO nimo_sketchbook(id,purchase_key,owned_at) VALUES(1,'test','2026-12-05');
    INSERT INTO nimo_sketches(title,intention,status,stroke_count,strokes_json) VALUES
      ('Tree','study','finished',1,'[{"points":[[0,0],[8,8]],"color":"#ffffff","width":2}]'),
      ('In progress','study','drawing',1,'[{"points":[[0,0],[8,8]],"color":"#ffffff","width":2}]');`);
  const env={DB,OPENAI_API_KEY:"mock",WORLD_INTERNAL_SECRET:"internal",SOCIAL_DRAFTS_ENABLED:"true",
    COMPACT_CONTEXT:"true",INTENTION_PROGRESS:"true",ARCHIVES:{put:async(_key,body)=>audits.push(body)}};
  const route=async(path,secret=false)=>worker.fetch(new Request("https://world.local"+path,
    {headers:secret?{Authorization:"Bearer internal"}:{}}),env,{});
  assert.equal((await tick(env,true)).status,"ok");
  const tool=requests[0].tools.find(x=>x.name==="draft_social_post");
  assert.ok(tool);
  assert.deepEqual(tool.parameters.properties.sketchId.anyOf[1].enum,[1]);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM social_drafts").get().n,1);
  const denied=await route("/social/drafts");
  assert.equal(denied.status,401);
  assert.ok(!(await denied.text()).includes(caption));
  const owner=await route("/social/drafts",true);
  assert.match(owner.headers.get("Cache-Control"),/no-store/);
  const {drafts}=await owner.json();
  assert.equal(drafts[0].text,caption);
  assert.equal(drafts[0].artwork.title,"Tree");
  const publicJournal=await route("/journal?window=all",true);
  assert.ok(!(await publicJournal.text()).includes(caption));
  assert.equal((await tick(env,true)).status,"ok"); // even a hallucinated tool cannot write a second row
  assert.ok(!requests[1].tools.some(x=>x.name==="draft_social_post"));
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM social_drafts").get().n,1);
  assert.ok(!JSON.stringify({audits,logs,requests}).includes(caption));
  for(const table of ["events","action_trace","world","episodic_memory"]){
    assert.ok(!JSON.stringify(sqlite.prepare("SELECT * FROM "+table).all()).includes(caption),table);
  }
});

test("the private option is absent while disabled or replying; malformed captions cannot leak",async t=>{
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  const requests=[], audits=[];
  let reply=responses("remember",{text:"Quiet in the garden.",intentDisposition:"keep"});
  t.mock.method(globalThis,"fetch",async(_url,init)=>{requests.push(JSON.parse(init.body));return reply.clone();});
  const env={DB,OPENAI_API_KEY:"mock",COMPACT_CONTEXT:"true",ARCHIVES:{put:async(_key,body)=>audits.push(body)}};
  await tick(env,true);
  assert.ok(!requests[0].tools.some(x=>x.name==="draft_social_post"));
  env.SOCIAL_DRAFTS_ENABLED="true";
  sqlite.exec("INSERT INTO events(kind,action,content) VALUES('visitor','VISITOR','Hello Nimo')");
  reply=responses("reply",{text:"Hello.",replyIntent:null,intentDisposition:"keep"});
  await tick(env,true);
  assert.deepEqual(requests[1].tools.map(x=>x.name),["reply"]);
  reply=responses("draft_social_post",{caption:caption.repeat(12),sketchId:null,goal:null,intentDisposition:"keep"});
  assert.equal((await tick(env,true)).status,"model_error");
  assert.ok(requests[2].tools.some(x=>x.name==="draft_social_post"));
  assert.ok(!JSON.stringify(audits).includes(caption));
  assert.ok(!JSON.stringify(sqlite.prepare("SELECT * FROM events").all()).includes(caption));
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM social_drafts").get().n,0);
  reply=select({sketchId:null});
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(sqlite.prepare("SELECT text AS value,sketch_id FROM social_drafts").get().value,caption);
});
