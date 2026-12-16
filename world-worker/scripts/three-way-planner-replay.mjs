// Three matched lanes. Exact inputs are passed privately; only redacted metrics go to stdout.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join,dirname,basename} from "node:path";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {loadWorldWorker,sqliteAdapter} from "./isolated-world.mjs";
import {importSnapshot} from "./snapshot-experiment.mjs";
import {importTypeScript} from "../tests/import-typescript.mjs";
import {score} from "./three-way-planner-score.mjs";
const {tick}=await loadWorldWorker();
const {fullnessFromHunger}=await importTypeScript(new URL("../../shared/world-model/world.ts",import.meta.url));
const {solPlanner,SOL_PLANNER_URL,SOL_PLANNER_MODEL,SOL_PLANNER_OUTPUT_TOKENS,SOL_PLANNER_MAX_REQUEST_BYTES}
  =await importTypeScript(new URL("../src/decision/sol-planner.ts",import.meta.url));
const paid=process.argv.includes("--paid"), [file,manifestFile]=process.argv.slice(2).filter(arg=>arg!=="--paid");
assert.ok(file&&manifestFile,"Pass the local world prompt and a private snapshot manifest");
const prompt=readFileSync(file), manifest=JSON.parse(readFileSync(manifestFile,"utf8"));
const hash=v=>createHash("sha256").update(v).digest("hex");
assert.equal(hash(prompt),"64708d30f643012ddce1d4389df36efb78fb37a2e653278c3f934d79821aaaa4");
const TURNS=manifest.turns;
assert.ok(Number.isInteger(TURNS)&&TURNS>=15&&TURNS<=20);
assert.ok(Array.isArray(manifest.snapshots)&&manifest.snapshots.length>=1&&manifest.snapshots.length<=2);
const sources=manifest.snapshots.map(s=>{
  assert.ok(["loop","normal"].includes(s.label)&&typeof s.file==="string"&&s.file===basename(s.file));
  assert.ok(/^[a-f0-9]{64}$/.test(s.sha256));
  const at=Date.parse(s.capturedAt);
  assert.ok(Number.isFinite(at)&&Number.isInteger(s.tick)&&s.tick>=0&&Number.isInteger(s.lastEvent)&&s.lastEvent>=0&&
    Number.isFinite(Date.parse(s.lastTick))&&Date.parse(s.lastTick)<=at);
  const sql=readFileSync(join(dirname(manifestFile),s.file));
  assert.equal(hash(sql),s.sha256);
  return {...s,at,sql};
});
assert.equal(new Set(sources.map(s=>s.sha256)).size,sources.length,"Do not relabel the same snapshot");
assert.equal(new Set(sources.map(s=>s.label)).size,sources.length);
if(paid)assert.equal(sources.length,2,"Paid comparison needs a pinned looping and normal snapshot");
// Validate both imports before any provider call. A matching digest alone
// does not prove the captured tick/event matches the declared stopping point.
for(const source of sources){
  const db=importSnapshot(source.sql.toString("utf8"));
  try{
    const pinned=JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
    assert.equal(pinned.tickCount,source.tick);
    assert.equal(pinned.lastTick,source.lastTick);
    assert.equal(db.prepare("SELECT max(id) AS n FROM events").get().n,source.lastEvent);
    assert.ok(!pinned.planner?.active,"Live snapshots must not carry an experimental side plan");
  }finally{db.close();}
}
const cap=(n)=>{const x=Number(n);assert.ok(Number.isFinite(x)&&x>0&&x<=10&&Number.isSafeInteger(x*10000));return x*10000;};
const rate=n=>{const x=Number(n);assert.ok(Number.isFinite(x)&&x>0&&x<=200);return x;};
if(paid)assert.ok(process.env.OPENAI_API_KEY&&process.env.REPLAY_APPROVED_CAP_PENCE,"Paid run requires its own explicit approved cap");
const LUNA_CAP=paid?cap(process.env.REPLAY_LUNA_CAP_PENCE):100000;
const SOL_CAP=paid?cap(process.env.REPLAY_SOL_CAP_PENCE):100000;
if(paid)assert.ok(LUNA_CAP+SOL_CAP<=cap(process.env.REPLAY_APPROVED_CAP_PENCE),"Planned reservations exceed approved combined cap");
const rates=paid?[rate(process.env.REPLAY_SOL_INPUT_USD_PER_MILLION),rate(process.env.REPLAY_SOL_OUTPUT_USD_PER_MILLION)]:[.3,1.5];
const solModel=process.env.REPLAY_SOL_MODEL??SOL_PLANNER_MODEL;
assert.match(solModel,/^gpt-6(?:\.\d+)?-sol$/);
let solSpent=0,solHeld=0,solDispatched=0,solStop=null;

const vars=Object.fromEntries([...readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8").split(/^\[vars\]\s*$/m)[1].split(/^\[/m)[0].matchAll(/^([A-Z_0-9]+)\s*=\s*"([^"]*)"\s*$/gm)].map(([,k,v])=>[k,v]));
assert.equal(vars.OPENAI_MODEL,"gpt-6-luna");
assert.equal(vars.STABLE_TRAVEL_PILOT,"false");
assert.equal(vars.WORLD_PROMPT_CACHE_PILOT,"true");
const RealDate=Date, send=globalThis.fetch, output={log:console.log,warn:console.warn,error:console.error};
const nativeClock=new DatabaseSync(":memory:");
let ms=0, settled=0, held=0, dispatched=0, stop=null;

const miles=new Set(["rest","code_draft","start_sketch","draw","finish_sketch","hang_art","pick_fruit","pick_flowers","plant_seed","water_plot","harvest","sell"]);
const goalTag=s=>typeof s!=="string"?null:/terminal|webpage|code|private.*draft/i.test(s)?"terminal":/gallery|art|sketch|draw/i.test(s)?"art":/quiet|pause|rest|bench/i.test(s)?"rest":/fruit|food|eat/i.test(s)?"food":"other";
const goalId=s=>typeof s==="string"?hash(s).slice(0,12):null;
async function run(arm,source){
  const START=source.at;
  ms=START;
  const sqlite=importSnapshot(source.sql.toString("utf8")),DB=sqliteAdapter(sqlite);
  const plannerModel=arm==="actor-only"?null:arm==="sol-plan"?solModel:"gpt-6-luna";
  const [inputRate,outputRate]=arm==="sol-plan"?rates:[.1,.5];
  const quote=(input,output)=>Math.ceil((input*inputRate+output*outputRate)*1.25);
  const readState=()=>JSON.parse(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state);
  const point=()=>sqlite.prepare("SELECT x,y FROM world_position WHERE id=1").get();
  const entries=[],steps=[];
  let request=null, logs=null, archives, lastEvent=0;
  const planCalls=[];
  try{
    sqlite.function("strftime",{varargs:true},(...args)=>{
      if(args.length===1||args[1]==="now")args[1]=new Date().toISOString();
      return nativeClock.prepare("SELECT strftime("+args.map(()=>"?").join(",")+") AS v").get(...args).v;
    });
    const original=readState(), initialPosition=point();
    const initialEvent=sqlite.prepare("SELECT max(id) AS n FROM events").get().n;
    assert.equal(original.tickCount,source.tick);
    assert.equal(original.lastTick,source.lastTick);
    assert.equal(initialEvent,source.lastEvent);
    const env={...vars,DB,API_BUDGET_ENABLED:"true",BOUNDED_GOALS:"true",OPENAI_API_KEY:"isolated",
      ARCHIVES:{get:async key=>key==="config/world-prompt-20261215-v2.txt"?{size:prompt.length,arrayBuffer:async()=>Uint8Array.from(prompt).buffer}:null,
        put:async(_key,value)=>{try{archives=JSON.parse(value)}catch{}}},
      WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
    globalThis.fetch=async(url,init)=>{
      if(entries.length>=TURNS||dispatched>=TURNS*3*sources.length)throw Error("Turn limit");
      const p=JSON.parse(init.body), r=sqlite.prepare("SELECT id,reserved AS reserve FROM api_budget_calls WHERE purpose='cognition' AND status='reserved' ORDER BY rowid DESC LIMIT 1").get();
      if(String(url)!=="https://api.openai.com/v1/responses"||p.model!=="gpt-6-luna"||p.tools?.[0]?.name!=="decide_turn"||!r||held||!p.prompt_cache_options||request){stop="unexpected_request";throw Error("No non-trial request allowed");}
      if(!Number.isSafeInteger(r.reserve)||r.reserve<=0||settled+r.reserve>LUNA_CAP){stop="cap";throw Error("Cap reached");}
      const before=JSON.parse(p.input.findLast(m=>m.role==="user").content);
      if(!Object.hasOwn(before,"goalLimit")||(!plannerModel&&before.plan)){stop="wrong_arm";throw Error("Arm not enabled as expected");}
      held=r.reserve;dispatched++;
      request={id:r.id,number:entries.length+1,at:new Date().toISOString(),prior:goalTag(before.currentIntention),
        goalLimit:before.goalLimit??null,planGoal:goalTag(before.plan?.goal)};
      entries.push(request);
      if(paid)return send(url,{...init,redirect:"error",headers:{...init.headers,Authorization:"Bearer "+process.env.OPENAI_API_KEY},signal:AbortSignal.timeout(90000)});
      const args={now:{action:"remember",text:"Offline transport preflight.",intentDisposition:"keep"},next:[],doneWhen:null};
      return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}],
        usage:{input_tokens:6900,output_tokens:150,input_tokens_details:{cached_tokens:0}}});
    };
    const planner=plannerModel?solPlanner(async body=>{
      // Bound the total calls even on malformed replies or unlimited mock budget.
      if(solStop||planCalls.length>=4)return new Response(null,{status:429});
      const payload=JSON.parse(body), bytes=Buffer.byteLength(body);
      assert.equal(payload.model,plannerModel);
      assert.equal(payload.tools.length,1);
      assert.equal(payload.tools[0].name,"record_plan");
      assert.equal(payload.max_output_tokens,SOL_PLANNER_OUTPUT_TOKENS);
      assert.ok(bytes<=SOL_PLANNER_MAX_REQUEST_BYTES);
      const reserve=quote((bytes+4096)*1.25,SOL_PLANNER_OUTPUT_TOKENS);
      if(solHeld||solSpent+reserve>SOL_CAP){solStop="cap";return new Response(null,{status:429});}
      solDispatched++;solHeld=reserve;
      const record={turn:entries.length,cost:null,outcome:"unsettled"};
      planCalls.push(record);
      let response;
      try{
        response=paid?await send(SOL_PLANNER_URL,{method:"POST",body,redirect:"error",signal:AbortSignal.timeout(20000),
          headers:{"Content-Type":"application/json",Authorization:"Bearer "+process.env.OPENAI_API_KEY}}):
          Response.json({status:"completed",usage:{input_tokens:1000,output_tokens:200},output:[{
            type:"function_call",name:"record_plan",arguments:JSON.stringify({
              goal:"Hang a finished artwork in the gallery",
              criteria:{outcomes:["hang_art"],stopAfter:6,at:null},
              projectId:null,nextStep:"Approach the gallery.",lesson:null,lessonEvidenceId:null,
            }),
          }]});
        const usage=(await response.clone().json()).usage;
        const counts=[usage?.input_tokens,usage?.output_tokens];
        if(!response.ok||!counts.every(n=>Number.isSafeInteger(n)&&n>=0))throw Error("Missing settlement");
        const read=usage.input_tokens_details?.cached_tokens??0,write=usage.input_tokens_details?.cache_write_tokens??0;
        if(![read,write].every(n=>Number.isSafeInteger(n)&&n>=0)||read+write>counts[0])throw Error("Invalid cache usage");
        const cost=quote(counts[0]-read*.9+write*.25,counts[1]);
        record.cost=cost;
        solSpent+=cost;solHeld=0;
        record.outcome=cost<=reserve?"settled":"overrun";
        if(cost>reserve)solStop="overrun";
        return response;
      }catch{
        // Keep the conservative reservation and stop the planner lane.
        solStop="unsettled";return new Response(null,{status:502});
      }
    },plannerModel):undefined;
    console.log=(tag,raw)=>{if(tag==="NIMO_DECISION_OUTCOME")logs=JSON.parse(raw);};
    console.warn=console.error=()=>{};
    for(let i=0;i<360&&!stop&&!solStop&&ms-START<6*3600000;i++){
      const before=readState(), pos=point();
      if(entries.length>=TURNS&&!before.actionSequence)break;
      archives=request=logs=null;
      lastEvent=sqlite.prepare("SELECT coalesce(max(id),0) m FROM events").get().m;
      const result=await tick(env,false,{planner,isolatedReplay:true});
      if(request){
        const charge=sqlite.prepare("SELECT charged,status,input_tokens FROM api_budget_calls WHERE id=?").get(request.id);
        if(charge?.status!=="settled"||charge.charged>held){stop="unsettled";break;}
        settled+=charge.charged;held=0;
        const d=archives?.outcome?.decision;
        const c=d?.goalContract;
        const disposition=d?.intentionUpdate?.operation??d?.intentDisposition;
        Object.assign(request,{status:result.status,input:charge.input_tokens,cost:charge.charged,
          chosen:logs?.tool??logs?.action??null,disposition:["complete","keep","abandon","set","revise"].includes(disposition)?disposition:null,
          proposed:goalTag(d?.goal),proposalId:goalId(d?.goal),
          criteria:c&&Array.isArray(c.outcomes)?{outcomes:c.outcomes.filter(v=>miles.has(v)),stopAfter:c.stopAfter,at:c.at}:null});
        delete request.id;
      }
      const after=readState(), current=point();
      const events=sqlite.prepare("SELECT action FROM events WHERE id>? AND kind IN ('tool','system') ORDER BY id").all(lastEvent).map(e=>e.action).filter(e=>typeof e==="string"&&/^[A-Z_]{1,45}$/.test(e));
      if(logs||request||events.length){
        const done=after.lastBoundedGoal?.tick===after.tickCount&&before.tickCount!==after.tickCount?after.lastBoundedGoal:null;
        const planResolution=before.tickCount!==after.tickCount&&after.planner?.lastResolution?.tick===after.tickCount
          ?after.planner.lastResolution:null;
        steps.push({abandonedSketch:logs?.tool==="finish_sketch"&&logs?.arguments?.status==="abandoned",planClosed:planResolution?.status==="completed",
          planClosedType:goalTag(planResolution?.goal),fullness:Math.round(100*fullnessFromHunger(after.emotions.hunger)),
          turn:entries.length,queued:!request,action:logs?.tool??logs?.action??null,failed:logs?.failed??null,status:result.status,events,
          earlier:goalId(before.currentGoal),later:goalId(after.currentGoal),laterType:goalTag(after.currentGoal),
          plan:goalTag(after.planner?.active?.goal),planCriteria:after.planner?.active?.criteria?.outcomes??null,planSeen:after.planner?.seen??false,planTrigger:after.planner?.active?.trigger??null,closed:done?.status??null,closedType:goalTag(done?.goal),from:pos,to:current});
      }
      if(result.status==="sleeping")break;
      const due=Date.parse(sqlite.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick);
      ms=result.status==="action_in_progress"?ms+3000:Math.max(ms+1000,Math.min(due||0,ms+60000));
    }
    return {arm,plannerModel,entries,steps,planCalls,score:score(steps,entries,planCalls),
      start:initialPosition,initialTick:original.tickCount,initialEvent,initialGoalId:goalId(original.currentGoal),
      finished:entries.length===TURNS&&!stop};
  }finally{
    globalThis.fetch=send;Object.assign(console,output);sqlite.close();
  }
}
globalThis.Date=class extends RealDate {constructor(...a){super(...(a.length?a:[ms]));} static now(){return ms;}};
const comparisons=[];
const orders=[["actor-only","luna-plan","sol-plan"],["sol-plan","luna-plan","actor-only"]];
try{
  for(const [i,source] of sources.entries()){
    if(stop||solStop)break;
    const arms=[];
    comparisons.push({snapshot:source.label,hash:source.sha256,arms});
    for(const arm of orders[i]){
      if(stop||solStop)break;
      arms.push(await run(arm,source));
    }
  }
}catch(error){stop??="runner_error";if(!paid)console.error(error);}
finally{globalThis.Date=RealDate;nativeClock.close();}
const complete=comparisons.length===sources.length&&comparisons.every(c=>c.arms.length===3&&c.arms.every(a=>a.finished));
process.stdout.write("NIMO_THREE_PLANNER "+JSON.stringify({mode:paid?"paid":"scripted",stop,dispatched,settled,held,plannerDispatched:solDispatched,plannerSpent:solSpent,plannerHeld:solHeld,plannerStop:solStop,complete,comparisons})+"\n");
if(stop||solStop||!complete)process.exitCode=2;
