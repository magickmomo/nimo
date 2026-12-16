// One capped isolated comparison. No D1, Oracle, Workshop, or R2 network writes.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {isolatedWorld,loadWorldWorker} from "./isolated-world.mjs";
import {importTypeScript} from "../tests/import-typescript.mjs";
const {LIVE_GARDEN_LANDMARKS:L}=await importTypeScript(new URL("../../shared/world-model/live-garden-layout.ts",import.meta.url));
const {isWalkable,shortestPath}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const {tick}=await loadWorldWorker();
const {solPlanner,SOL_PLANNER_URL,SOL_PLANNER_MODEL,SOL_PLANNER_OUTPUT_TOKENS,SOL_PLANNER_MAX_REQUEST_BYTES}
  =await importTypeScript(new URL("../src/decision/sol-planner.ts",import.meta.url));
const paid=process.argv.includes("--paid"), file=process.argv[2];
const prompt=readFileSync(file);
const hash=v=>createHash("sha256").update(v).digest("hex");
assert.equal(hash(prompt),"64708d30f643012ddce1d4389df36efb78fb37a2e653278c3f934d79821aaaa4");
// No default prices or approval for a paid trial. Pass explicit, verified
// standard rates in USD/million tokens and an approved per-lane cap in pence.
const cap=(n)=>{const x=Number(n);assert.ok(Number.isFinite(x)&&x>0&&x<=100&&Number.isSafeInteger(x*10000));return x*10000;};
const rate=n=>{const x=Number(n);assert.ok(Number.isFinite(x)&&x>0&&x<=200);return x;};
if(paid)assert.ok(process.env.OPENAI_API_KEY);
const LUNA_CAP=paid?cap(process.env.REPLAY_LUNA_CAP_PENCE):100000;
const SOL_CAP=paid?cap(process.env.REPLAY_SOL_CAP_PENCE):100000;
const rates=paid?[rate(process.env.REPLAY_SOL_INPUT_USD_PER_MILLION),rate(process.env.REPLAY_SOL_OUTPUT_USD_PER_MILLION)]:[.3,1.5];
const solModel=process.env.REPLAY_SOL_MODEL??SOL_PLANNER_MODEL;
assert.match(solModel,/^gpt-6(?:\.\d+)?-sol$/);
let solSpent=0,solHeld=0,solDispatched=0,solStop=null;
const solQuote=(input,output)=>Math.ceil((input*rates[0]+output*rates[1])*1.25);
const vars=Object.fromEntries([...readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8").split(/^\[vars\]\s*$/m)[1].split(/^\[/m)[0].matchAll(/^([A-Z_0-9]+)\s*=\s*"([^"]*)"\s*$/gm)].map(([,k,v])=>[k,v]));
assert.equal(vars.OPENAI_MODEL,"gpt-6-luna");
assert.equal(vars.STABLE_TRAVEL_PILOT,"false");
assert.equal(vars.WORLD_PROMPT_CACHE_PILOT,"true");
const RealDate=Date, send=globalThis.fetch, output={log:console.log,warn:console.warn,error:console.error};
const nativeClock=new DatabaseSync(":memory:");
let ms=0, settled=0, held=0, dispatched=0, stop=null;

const miles=new Set(["rest","code_draft","start_sketch","draw","finish_sketch","hang_art","pick_fruit","pick_flowers","plant_seed","water_plot","harvest","sell"]);
const goalTag=s=>typeof s!=="string"?null:/terminal|webpage|code|private.*draft/i.test(s)?"terminal":/quiet|pause|rest|bench/i.test(s)?"rest":/art|sketch|draw/i.test(s)?"art":/fruit|food|eat/i.test(s)?"food":"other";
const goalId=s=>typeof s==="string"?hash(s).slice(0,12):null;
function fixture(db,scene){
  const rest=scene==="rest", goal=rest?"Step away from the boundary and take a quiet pause among the nearby trees.":"Go to the Terminal and save a small private web-page draft.";
  const target=rest?L.BN:L.PC;
  assert.ok(target&&Number.isInteger(target.x));
  const neighbors=[[1,0],[-1,0],[0,1],[0,-1]].map(([x,y])=>({x:target.x+x,y:target.y+y})).filter(isWalkable);
  const distance=p=>Math.min(...neighbors.map(n=>{const route=shortestPath(p,n);return p.x===n.x&&p.y===n.y?0:route?.length?route.length-1:99}));
  const candidates=Array.from({length:256},(_,i)=>({x:i%16,y:Math.floor(i/16)}));
  const start=rest?{x:4,y:3}:candidates.find(p=>isWalkable(p)&&distance(p)===4);
  assert.ok(start&&isWalkable(start)&&distance(start)<99);
  db.prepare("UPDATE world_position SET x=?,y=?").run(start.x,start.y);
  db.prepare("INSERT OR IGNORE INTO world_seen(x,y) VALUES(?,?)").run(target.x,target.y);
  db.prepare("INSERT INTO nimo_projects(id,title,objective,next_step,status) VALUES(2,?,?,?,'paused')").run("Garden study","Keep observations for later","Pause for now");
  const attempts=[];
  if(rest){
    const positions=[[7,1,6,2],[6,2,5,3],[5,3,5,4]];
    for(const [i,[x,y,tx,ty]] of positions.entries()){
      const at=new Date(ms-(3-i)*120000).toISOString();
      const message="TRAVEL OK: arrived at ("+tx+", "+ty+"); previously visited tile.";
      const id=Number(db.prepare("INSERT INTO events(created_at,kind,action,content) VALUES(?,'tool','TRAVEL_OK',?)").run(at,message).lastInsertRowid);
      db.prepare("INSERT OR IGNORE INTO world_visited(x,y) VALUES(?,?)").run(tx-1,ty-1);
      attempts.push({tick:10+i,action:"travel_to",status:"observed",eventId:id,outcome:message,intentionSince:10,effect:{kind:"position",from:{x,y},to:{x:tx,y:ty},destination:"revisit"}});
    }
  }
  const state=JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
  Object.assign(state,{currentGoal:goal,tickCount:rest?12:0,lastTick:new Date(ms-180000).toISOString(),
    intentionProgress:{since:rest?10:0,attempts,lastTransition:null,familiarExplorationAttempts:attempts.length},
    emotions:{...state.emotions,hunger:rest?.24:.25,curiosity:rest?.85:.65}});
  db.prepare("UPDATE world SET state=?,next_tick=? WHERE id=1").run(JSON.stringify(state),new Date(ms-1000).toISOString());
  return {goal, distance,start,target:{x:target.x,y:target.y}};
}
async function run(scene,arm){
  ms=Date.parse("2026-12-16T08:27:11Z");
  const {DB,sqlite}=isolatedWorld();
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
    const f=fixture(sqlite,scene);
    const env={...vars,DB,API_BUDGET_ENABLED:"true",BOUNDED_GOALS:"true",OPENAI_API_KEY:"isolated",
      ARCHIVES:{get:async key=>key==="config/world-prompt-20261215-v2.txt"?{size:prompt.length,arrayBuffer:async()=>Uint8Array.from(prompt).buffer}:null,
        put:async(_key,value)=>{try{archives=JSON.parse(value)}catch{}}},
      WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
    globalThis.fetch=async(url,init)=>{
      if(entries.length>=12||dispatched>=48)throw Error("Turn limit");
      const p=JSON.parse(init.body), r=sqlite.prepare("SELECT id,reserved AS reserve FROM api_budget_calls WHERE purpose='cognition' AND status='reserved' ORDER BY rowid DESC LIMIT 1").get();
      if(String(url)!=="https://api.openai.com/v1/responses"||p.model!=="gpt-6-luna"||p.tools?.[0]?.name!=="decide_turn"||!r||held||!p.prompt_cache_options||request){stop="unexpected_request";throw Error("No non-trial request allowed");}
      if(!Number.isSafeInteger(r.reserve)||r.reserve<=0||settled+r.reserve>LUNA_CAP){stop="cap";throw Error("Cap reached");}
      const before=JSON.parse(p.input.findLast(m=>m.role==="user").content);
      if(!Object.hasOwn(before,"goalLimit")||(arm==="luna"&&before.plan)){stop="wrong_arm";throw Error("Arm not enabled as expected");}
      held=r.reserve;dispatched++;
      request={id:r.id,number:entries.length+1,at:new Date().toISOString(),prior:goalTag(before.currentIntention),
        goalLimit:before.goalLimit??null,planGoal:goalTag(before.plan?.goal)};
      entries.push(request);
      if(paid)return send(url,{...init,redirect:"error",headers:{...init.headers,Authorization:"Bearer "+process.env.OPENAI_API_KEY},signal:AbortSignal.timeout(90000)});
      const args={now:{action:"remember",text:"Offline transport preflight.",intentDisposition:"keep"},next:[],doneWhen:null};
      return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}],
        usage:{input_tokens:6900,output_tokens:150,input_tokens_details:{cached_tokens:0}}});
    };
    const planner=arm==="sol_luna"?solPlanner(async body=>{
      // Bound the total calls even on malformed replies or unlimited mock budget.
      if(solStop||solDispatched>=4)return new Response(null,{status:429});
      const payload=JSON.parse(body), bytes=Buffer.byteLength(body);
      assert.equal(payload.model,solModel);
      assert.equal(payload.tools.length,1);
      assert.equal(payload.tools[0].name,"record_plan");
      assert.equal(payload.max_output_tokens,SOL_PLANNER_OUTPUT_TOKENS);
      assert.ok(bytes<=SOL_PLANNER_MAX_REQUEST_BYTES);
      const reserve=Math.ceil(((bytes+4096)*rates[0]*1.25+SOL_PLANNER_OUTPUT_TOKENS*rates[1])*1.25);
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
              goal:scene==="rest"?"Rest once at the nook":"Save a small private web-page draft at the Terminal",
              criteria:{outcomes:[scene==="rest"?"rest":"code_draft"],stopAfter:6,at:null},
              projectId:null,nextStep:scene==="rest"?"Travel to the nook.":"Travel to the Terminal.",lesson:null,lessonEvidenceId:null,
            }),
          }]});
        const usage=(await response.clone().json()).usage;
        const counts=[usage?.input_tokens,usage?.output_tokens];
        if(!response.ok||!counts.every(n=>Number.isSafeInteger(n)&&n>=0))throw Error("Missing settlement");
        // Standard rates: cache reads at 0.1x and cache writes at 1.25x.
        const read=usage.input_tokens_details?.cached_tokens??0;
        const write=usage.input_tokens_details?.cache_write_tokens??0;
        if(![read,write].every(n=>Number.isSafeInteger(n)&&n>=0)||read+write>counts[0])throw Error("Invalid cache usage");
        const cost=solQuote(counts[0]-read*.9+write*.25,counts[1]);
        record.cost=cost;
        solSpent+=cost;solHeld=0;
        record.outcome=cost<=reserve?"settled":"overrun";
        if(cost>reserve)solStop="overrun";
        return response;
      }catch{
        // Keep the conservative reservation and stop the planner lane.
        solStop="unsettled";return new Response(null,{status:502});
      }
    },solModel):undefined;
    console.log=(tag,raw)=>{if(tag==="NIMO_DECISION_OUTCOME")logs=JSON.parse(raw);};
    console.warn=console.error=()=>{};
    for(let i=0;i<180&&!stop;i++){
      const before=readState(), pos=point();
      if(entries.length>=12&&!before.actionSequence)break;
      archives=request=logs=null;
      lastEvent=sqlite.prepare("SELECT coalesce(max(id),0) m FROM events").get().m;
      const result=await tick(env,true,{planner});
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
        steps.push({turn:entries.length,queued:!request,action:logs?.tool??logs?.action??null,failed:logs?.failed??null,status:result.status,events,
          earlier:goalId(before.currentGoal),later:goalId(after.currentGoal),laterType:goalTag(after.currentGoal),
          plan:goalTag(after.planner?.active?.goal),planCriteria:after.planner?.active?.criteria?.outcomes??null,planUsed:after.planner?.seen??false,planTrigger:after.planner?.active?.trigger??null,closed:done?.status??null,closedType:goalTag(done?.goal),distance:[f.distance(pos),f.distance(current)]});
      }
      const elapsed=result.status==="action_in_progress"?10000:150000;
      ms+=elapsed;
    }
    return {scene,arm,entries,steps,planCalls,start:f.start,target:f.target,initialGoalId:goalId(f.goal),finished:entries.length===12&&!stop};
  }finally{
    globalThis.fetch=send;Object.assign(console,output);sqlite.close();
  }
}
globalThis.Date=class extends RealDate {constructor(...a){super(...(a.length?a:[ms]));} static now(){return ms;}};
const arms=[];
try{
  // Alternate arm order to avoid giving the same side the first cold request.
  for(const [scene,arm] of [["rest","luna"],["rest","sol_luna"],["terminal","sol_luna"],["terminal","luna"]]){
    if(stop)break;
    arms.push(await run(scene,arm));
  }
}catch{stop??="runner_error";}finally{globalThis.Date=RealDate;nativeClock.close();}
process.stdout.write("NIMO_SOL_SCREEN "+JSON.stringify({mode:paid?"paid":"scripted",stop,dispatched,settled,held,solDispatched,solSpent,solHeld,solStop,arms})+"\n");
if(stop||arms.some(a=>!a.finished))process.exitCode=2;
