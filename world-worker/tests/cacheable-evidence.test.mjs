import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const captureContext=payload=>JSON.parse(payload.input.split("\n\n",3)[1]);
const tool=(p,name)=>p.tools[0].parameters.properties.now.anyOf.find(x=>x.properties.action?.enum[0]===name).properties;
const select=(action,args)=>Response.json({output:[{
  type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{action,...args},next:[]}),
}]});
const settings=(DB,candidate)=>({DB,OPENAI_API_KEY:"offline",ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",
  COMPACT_CONTEXT:"true",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true",
  EVIDENCE_IDS_IN_CONTEXT:candidate?"true":undefined});
function fixture(id){
  const f=isolatedWorld();
  f.sqlite.exec("UPDATE events SET created_at='2026-12-12T12:00:00Z'");
  f.sqlite.exec("UPDATE world SET state=json_set(state,'$.currentGoal','Eat a piece of fruit') WHERE id=1");
  if(id)f.sqlite.prepare("INSERT INTO events(id,created_at,kind,action,content) VALUES(?,'2026-12-12T12:00:00Z','tool','EAT_OK','Ate a useful piece of amber fruit.')").run(id);
  return f;
}

test("changing or removing evidence keeps candidate schemas byte-identical for a matched menu",async t=>{
  const {tick}=await loadWorldWorker();
  const captured=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    captured.push(JSON.parse(init.body));
    return select("remember",{text:"Noted.",intentDisposition:"keep"});
  });
  for(const candidate of [false,true])for(const id of [10,20,0]){
    const {DB,sqlite}=fixture(id);
    assert.equal((await tick(settings(DB,candidate),true)).status,"ok");
    sqlite.close();
  }
  const [a,b,c,d,e,f]=captured;
  assert.notEqual(JSON.stringify(a.tools),JSON.stringify(b.tools));
  assert.notEqual(JSON.stringify(b.tools),JSON.stringify(c.tools));
  assert.equal(JSON.stringify(d.tools),JSON.stringify(e.tools));
  assert.equal(JSON.stringify(e.tools),JSON.stringify(f.tools));
  assert.equal(captureContext(a).citableEvidence,undefined);
  assert.deepEqual(captureContext(d).citableEvidence,{think:[10],intention:[10]});
  assert.deepEqual(captureContext(e).citableEvidence,{think:[20],intention:[20]});
  assert.deepEqual(captureContext(f).citableEvidence,{think:[],intention:[]});
  for(const [baseline,candidate] of [[a,d],[b,e],[c,f]]){
    const {citableEvidence:_,...ctx}=captureContext(candidate);
    assert.deepEqual(ctx,captureContext(baseline));
    for(const name of ["think","update_intention"]){
      const fields=tool(candidate,name);
      assert.deepEqual(fields.evidenceEventIds.items,{type:"integer"});
      assert.equal(fields.evidenceEventIds.maxItems,4);
    }
  }
  if(process.env.NIMO_CACHE_EVIDENCE_PAYLOAD){
    const {writeFileSync}=await import("node:fs");
    writeFileSync(process.env.NIMO_CACHE_EVIDENCE_PAYLOAD,JSON.stringify(captured));
  }
});

test("the integrated Worker still rejects invalid, duplicate and unavailable citations",async t=>{
  const {tick}=await loadWorldWorker();
  let action,args;
  t.mock.method(globalThis,"fetch",async()=>select(action,args));
  for(const actionName of ["think","update_intention"]){
    for(const [available,ids,good] of [[10,[10],true],[10,[11],false],[10,[10,10],false],[0,[10],false],[0,[],actionName==="think"]]){
      action=actionName;
      args=action==="think"
        ?{purpose:"evaluation",assessment:"The meal is recorded.",nextStep:null,evidenceEventIds:ids,intentDisposition:"keep"}
        :{operation:"complete",goal:null,reason:"The meal is recorded.",evidenceEventIds:ids};
      const {DB,sqlite}=fixture(available);
      const result=await tick(settings(DB,true),true);
      assert.equal(result.status,good?"ok":"model_error",JSON.stringify({action,available,ids}));
      assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action=?").get(action==="think"?"THINK":"INTENTION_UPDATE").n,good?1:0);
      sqlite.close();
    }
  }
});

test("cache-friendly citations and a dropped follow-up can coexist on one turn",async t=>{
  const {tick}=await loadWorldWorker();
  const {DB,sqlite}=fixture(10);
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    assert.deepEqual(captureContext(JSON.parse(init.body)).citableEvidence,{think:[10],intention:[10]});
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({
      now:{action:"think",purpose:"evaluation",assessment:"The meal is recorded.",nextStep:null,
        evidenceEventIds:[10],intentDisposition:"keep"},
      next:[{action:"travel_to_object",target:"tree_004",seed:null}],
    })}]});
  });
  assert.equal((await tick(settings(DB,true),true)).status,"ok");
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM events WHERE action='THINK'").get().n,1);
  const row=sqlite.prepare("SELECT metadata FROM action_trace WHERE kind='decide' AND status='completed'").get();
  assert.equal(JSON.parse(row.metadata).sequenceTailDropped,"plan_step_invalid");
  assert.equal(JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state).actionSequence,undefined);
  sqlite.close();
});
