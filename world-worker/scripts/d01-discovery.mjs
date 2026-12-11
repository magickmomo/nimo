import assert from "node:assert/strict";
import {mkdirSync,writeFileSync,readFileSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
import {build} from "esbuild";
import {isolatedWorld} from "./isolated-world.mjs";
const [mode,out]=process.argv.slice(2);
assert.ok(["smoke","paid"].includes(mode)&&out);
const paid=mode==="paid", target=paid?50:1;
assert.ok(!paid||process.env.OPENAI_API_KEY);
mkdirSync(out,{recursive:true});
const originalFetch=globalThis.fetch, log=console.log.bind(console);
const clamp=x=>Math.max(0,Math.min(1,x));
const nextPressure=(p,n)=>clamp(p+.02-(n===null?0:.20*n));
assert.equal(nextPressure(.5,0),.52);
assert.equal(nextPressure(.5,null),.52);
assert.ok(nextPressure(.5,.8)<nextPressure(.5,0));
const guidance="Fullness 100 is full, 0 is starving; discovery is an intrinsic interest in learning and reducing uncertainty, not action variety. Familiar or unfamiliar activities may satisfy it if they yield substantive new understanding. Discovery never overrides essential needs. Energy, happiness and boredom are paused. Food effects are learned from verified outcomes. Inventory holds nine fruit.";
async function worker(arm){
 const {outputFiles}=await build({entryPoints:[new URL("../src/index.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node",plugins:[{name:"d01-experiment-only",setup(ctx){
  ctx.onLoad({filter:/\/src\/index\.ts$/},({path})=>({contents:readFileSync(path,"utf8")+'\nexport { advanceJourney } from "./journeys";\nexport { dynamicAppraise } from "./affect/dynamic-appraisal";\nexport { appraisalRequest } from "./affect/live";\n',loader:"ts"}));
  if(arm==="discovery")ctx.onLoad({filter:/\/src\/decision\/decide\.ts$/},({path})=>{
   let s=readFileSync(path,"utf8");const old="Fullness 100 is full, 0 is starving; curiosity is a soft motivation, never prohibits productive routines or overrides essential needs. Energy, happiness and boredom are paused. Food effects are learned from verified outcomes. Inventory holds nine fruit.";
   assert.ok(s.includes(old)); s=s.replace(old,guidance);
   const k="curiosity:Math.round((modelEmotions.curiosity??0.35)*100)";
   assert.ok(s.includes(k));s=s.replace(k,"discovery:Math.round((modelEmotions.curiosity??0.35)*100)");
   return {contents:s,loader:"ts"};
  });
  if(arm==="discovery")ctx.onLoad({filter:/\/src\/turn\/tick\.ts$/},({path})=>{
   let s=readFileSync(path,"utf8");
   const k="(emotions.curiosity??0.35)-asyncNovelty";
   assert.ok(s.includes(k));s=s.replace(k,"(emotions.curiosity??0.35)");
   const k2="emotions:curiosity?{...state.emotions,curiosity:curiosity.value}:state.emotions,";
   assert.ok(s.includes(k2));s=s.replace(k2,"emotions:state.emotions,");
   return {contents:s,loader:"ts"};
  });
 }}]});
 return import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
}
async function run(arm){
 const {sqlite,DB}=isolatedWorld();
 // Identical initial capabilities, including a sketchbook; no assigned activity or goal.
 sqlite.prepare("INSERT OR IGNORE INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,?,?)").run(new Date().toISOString(),"d01-fixture");
 const {tick,advanceJourney,dynamicAppraise,appraisalRequest}=await worker(arm);
 const env={DB,OPENAI_API_KEY:paid?process.env.OPENAI_API_KEY:"offline",OPENAI_MODEL:"gpt-6-luna",MEMORY_CONSOLIDATION_ENABLED:"true",STRUCTURED_THINKING:"true",INTENTION_PROGRESS:"true",COMPACT_CONTEXT:"true"};
 const attempts=[],calls=[],outcomes=[],appraisals=[],history=[];
 let decisions=0, spent=0, fatal=null;
 const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
 const initial=state().emotions;
 let seenEvent=sqlite.prepare("SELECT COALESCE(MAX(id),0) AS id FROM events").get().id;
 const report=()=>writeFileSync(out+"/"+mode+"-"+arm+".json",JSON.stringify({arm,initial,attempts,calls,outcomes,appraisals,final:state().emotions,estimatedGBP:spent},null,2));
 console.log=(tag,data)=>{if(tag==="NIMO_DECISION_OUTCOME")outcomes.push(JSON.parse(data));};
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url), req=JSON.parse(init.body);
  assert.equal(u.origin,"https://api.openai.com");
  assert.ok(["/v1/responses","/v1/chat/completions"].includes(u.pathname));
  const primary=u.pathname==="/v1/responses";
  if(primary){assert.ok(++decisions<=target); const bytes=JSON.stringify(req).length; if(!paid)calls.push({primary,bytes,request:req});}
  if(!paid){
   if(primary)return Response.json({output:[{type:"function_call",name:"think",arguments:JSON.stringify({purpose:"reflection",assessment:"Offline smoke test",nextStep:null,evidenceEventIds:[],intentDisposition:"keep"})}]});
   return Response.json({choices:[{message:{content:'{"reviewSummary":"","memories":[]}'}}]});
  }
  // Conservative local experiment ceiling, independent of production ledgers.
  assert.ok(calls.length<180,"Request count cap");
  const reserve=(Buffer.byteLength(init.body)+4096)*.000000125+(req.max_output_tokens??req.max_completion_tokens??2200)*.000000625;
  if(spent+reserve>.25){fatal="Arm cost ceiling";throw Error(fatal);}
  spent+=reserve;
  const response=await originalFetch(url,init);
  const body=await response.clone().json().catch(()=>null);
  const usage=body?.usage;
  const input=usage?.input_tokens??usage?.prompt_tokens, output=usage?.output_tokens??usage?.completion_tokens;
  if(Number.isFinite(input)&&Number.isFinite(output))spent+=input*.000000125+output*.000000625-reserve;
  calls.push({primary,model:req.model,status:response.status,usage});
  if(primary&&Number.isFinite(input)&&input>6000){fatal="Decision input exceeded 6000 tokens";throw Error(fatal); }
  return response;
 };
 const provider={model:"gpt-6-luna",async complete(system,input){
  if(!paid)throw Error("No paid appraisal in smoke");
  const r=await globalThis.fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+env.OPENAI_API_KEY,"Content-Type":"application/json"},body:appraisalRequest(system,input),signal:AbortSignal.timeout(45000)});
  const b=await r.json();assert.ok(r.ok&&b.choices?.[0]?.finish_reason==="stop","Appraisal failed");
  return JSON.parse(b.choices[0].message.content);
 }};
 async function observe(){
  const events=sqlite.prepare("SELECT id,created_at,action,content,kind FROM events WHERE id>? ORDER BY id").all(seenEvent);
  let gain=0, evaluated=0;
  for(const row of events){
   seenEvent=row.id;
   if(row.kind!=="tool"||!row.action||["ORACLE_ASK","TRAVEL_START","SELL_QUANTITY_REQUEST","RETRIEVAL_OK"].includes(row.action))continue;
   const current={id:String(row.id),at:Date.parse(row.created_at),action:row.action,outcome:row.content.slice(0,480),status:"observed"};
   if(!Number.isFinite(current.at))continue;
   if(paid){
    const prior=history.filter(e=>e.at<current.at).slice(-16);
    const appraisal=await dynamicAppraise({current,history:prior},provider);
    const novelty=appraisal?.scores.novelty??null;
    appraisals.push({eventId:row.id,action:row.action,novelty,explanation:appraisal?.explanation.novelty,evidence:appraisal?.evidence.novelty});
    if(novelty!==null){gain=Math.max(gain,novelty);evaluated++;}
   }
   history.push(current);
  }
  return {gain:evaluated?gain:null};
 }
 try{
  let loops=0;
  while(decisions<target){
   assert.ok(++loops<5000,"Loop limit");
   const before=state().emotions.curiosity;
   const result=await tick(env,true);
   if(result.status==="action_in_progress"){
    // Any completed journey evidence is processed before the next model decision.
    const {gain}=await observe();
    if(arm==="discovery"&&gain!==null)sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.curiosity',?) WHERE id=1").run(clamp(state().emotions.curiosity-.20*gain));
    await delay(750);continue;
   }
   if(fatal)throw Error(fatal);
   if(result.status==="model_error"){
    const diagnostic=sqlite.prepare("SELECT content FROM events WHERE action=\x27ERROR\x27 ORDER BY id DESC LIMIT 1").get()?.content??"Unknown model error";
    attempts.push({ordinal:decisions,status:"model_error",diagnostic,pressureBefore:before,pressureAfter:state().emotions.curiosity});
    report();log(arm+" "+decisions+"/"+target+" model_error: "+diagnostic.slice(0,250));continue;
   }
   assert.equal(result.status,"ok",JSON.stringify(result));
   const {gain}=await observe();
   if(arm==="discovery")sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.curiosity',?) WHERE id=1").run(nextPressure(before,gain));
   attempts.push({ordinal:decisions,status:"ok",pressureBefore:before,pressureAfter:state().emotions.curiosity,discoveryGain:gain});
   report();log(arm+" "+decisions+"/"+target);
  }
  assert.equal(decisions,target);
 }finally{report();globalThis.fetch=originalFetch;console.log=log;sqlite.close();}
}
const failures=[];
for(const arm of ["discovery","control"]){
 try{await run(arm);}catch(e){failures.push({arm,error:String(e)});log(arm+" stopped: "+String(e));}
}
if(failures.length)process.exitCode=1;
