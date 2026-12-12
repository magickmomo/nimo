import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const env = DB => ({
  DB, OPENAI_API_KEY:"offline", COMPACT_CONTEXT:"true", INTENTION_PROGRESS:"true",
  STRUCTURED_THINKING:"true", REFLECTION_FOLLOW_THROUGH:"true", ACTION_SEQUENCES:"true",
});
const names = payload => payload.tools.map(tool=>tool.name);
const call = (name,args) => Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});

test("plain Observe is unavailable before and after THINK, but real actions remain",async t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  const {tick}=await loadWorldWorker();
  sqlite.exec("UPDATE world_position SET x=4,y=2");
  const payloads=[];
  const stub=t.mock.method(globalThis,"fetch",async (_url,init)=>{
    payloads.push(JSON.parse(init.body));
    return payloads.length===1
      ?call("think",{purpose:"reflection",assessment:"Consider the garden.",nextStep:null,evidenceEventIds:[],intentDisposition:"keep"})
      :call("inspect",{direction:"north",goal:null,intentDisposition:"keep"});
  });
  assert.equal((await tick(env(DB),true)).action,"THINK");
  assert.equal((await tick(env(DB),true)).action,"ACT");
  assert.equal(stub.mock.callCount(),2);
  for(const payload of payloads) {
    assert.ok(!names(payload).includes("observe"));
    assert.ok(names(payload).includes("update_intention"));
    assert.ok(names(payload).includes("inspect"));
    assert.ok(names(payload).includes("travel_to"));
  }
  assert.ok(names(payloads[0]).includes("think"));
  assert.ok(!names(payloads[1]).includes("think"));
});

for(const legacy of [false,true]){
  test(`reject plain Observe without journaling it (${legacy?"structured output":"tool call"})`,async t=>{
    const {DB,sqlite}=isolatedWorld();
    t.after(()=>sqlite.close());
    const {tick}=await loadWorldWorker();
    const stub=t.mock.method(globalThis,"fetch",async (_url,init)=>{
      const payload=JSON.parse(init.body);
      if(!legacy){
        assert.ok(!names(payload).includes("observe"));
        return call("observe",{text:"Should never be saved.",intentDisposition:"keep"});
      }
      const schema=payload.response_format.json_schema.schema;
      assert.ok(!schema.properties.action.enum.includes("OBSERVE"));
      assert.ok(!payload.messages[0].content.includes("OBSERVE"));
      return Response.json({choices:[{message:{content:JSON.stringify({
        action:"OBSERVE",monologue:"Should never be saved.",activity:"observe",goal:null,
        identityUpdate:null,toolCall:null,replyIntent:null,intentDisposition:"keep",
      })}}]});
    });
    const result=await tick({...env(DB),OPENAI_MODEL:legacy?"gpt-4o-mini":undefined},true);
    assert.equal(result.status,"model_error");
    assert.equal(stub.mock.callCount(),1);
    const {metadata}=sqlite.prepare("SELECT metadata FROM action_trace WHERE kind='decide'").get();
    assert.equal(JSON.parse(metadata).reasonCode,"observe_unavailable");
    assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='OBSERVE'").get().n,0);
  });
}
