import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

const privateText="PRIVATE_CAPTION_MUST_NOT_APPEAR";
const fn=(name,args)=>({type:"function_call",name,arguments:typeof args==="string"?args:JSON.stringify(args)});
const reply=(...output)=>Response.json({output,usage:{input_tokens:5000,output_tokens:90}});
const validThought={purpose:"evaluation",assessment:privateText,nextStep:null,evidenceEventIds:[],intentDisposition:"keep"};
const cases=[
  ["missing_tool_call",()=>reply({type:"message",content:[{type:"output_text",text:privateText}]})],
  ["multiple_tool_calls",()=>reply(fn("observe",{}),fn("think",{}))],
  ["provider_http_error",()=>Response.json({error:{message:privateText}},{status:503})],
  ["provider_response_invalid",()=>new Response(privateText)],
  ["tool_arguments_invalid",()=>reply(fn("draft_social_post",privateText))],
  ["plan_first_step_unavailable",()=>reply(fn("plan_actions",{first:privateText,next:[]}))],
  ["plan_step_invalid",()=>reply(fn("plan_actions",{first:"travel_to_object:tree_004",next:[{action:"buy_item",target:privateText,seed:null}]}))],
  ["structured_thought_invalid_fields",()=>reply(fn("think",{...validThought,purpose:"unknown"}))],
  ["structured_thought_invalid_text",()=>reply(fn("think",{...validThought,assessment:privateText.repeat(25)}))],
  ["structured_thought_invalid_evidence",()=>reply(fn("think",{...validThought,evidenceEventIds:[9999]}))],
  ["intention_update_invalid_fields",()=>reply(fn("update_intention",{reason:privateText}))],
  ["intention_update_invalid_goal",()=>reply(fn("update_intention",{operation:"revise",goal:privateText,reason:"A reason.",evidenceEventIds:[]}))],
  ["intention_update_invalid_evidence",()=>reply(fn("update_intention",{operation:"set",goal:"Reach the garden nook",reason:privateText,evidenceEventIds:[9999]}))],
  ["decision_validation_failed",()=>reply(fn("draft_social_post",{text:privateText}))],
];
for(const [code,response] of cases){
  test("failure log records "+code+" and no private reply",async t=>{
    const {DB,sqlite}=isolatedWorld();
    t.after(()=>sqlite.close());
    const {tick}=await loadWorldWorker();
    const archives=[];
    sqlite.exec("UPDATE world_position SET x=4,y=6");
    t.mock.method(globalThis,"fetch",async (_url,init)=>{
      const {tools}=JSON.parse(init.body);
      assert.ok(tools.some(x=>x.name==="plan_actions"));
      assert.ok(tools.some(x=>x.name==="draft_social_post"));
      return response();
    });
    const result=await tick({DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",SOCIAL_DRAFTS_ENABLED:"true",
      ACTION_SEQUENCES:"true",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true",
      ARCHIVES:{put:async (_key,body)=>{archives.push(JSON.parse(body))}}},true);
    assert.equal(result.status,"model_error");
    const trace=sqlite.prepare("SELECT result,metadata FROM action_trace WHERE kind='decide'").get();
    assert.equal(trace.result,"Model decision failed (private draft option was offered)");
    assert.equal(JSON.parse(trace.metadata).reasonCode,code);
    assert.match(JSON.parse(trace.metadata).decisionAuditKey,/^decision-context\//);
    assert.ok(!JSON.stringify(trace).includes(privateText));
    assert.equal(archives.length,1);
    assert.equal(archives[0].outcome.reasonCode,code);
    assert.ok(!JSON.stringify(archives[0]).includes(privateText));
    assert.ok(!sqlite.prepare("SELECT content FROM events WHERE action='ERROR'").get().content.includes(privateText));
  });
}
