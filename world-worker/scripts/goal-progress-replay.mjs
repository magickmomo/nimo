// Reconstructed scenarios from observed live failure modes. Each arm starts
// with the identical database, existing world rules, and pinned world prompt.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {isolatedWorld,loadWorldWorker} from "./isolated-world.mjs";
import {importTypeScript} from "../tests/import-typescript.mjs";

const [promptPath,flag]=process.argv.slice(2),paid=flag==="--paid";
const prompt=readFileSync(promptPath);
const hash=v=>createHash("sha256").update(v).digest("hex");
assert.equal(hash(prompt),"64708d30f643012ddce1d4389df36efb78fb37a2e653278c3f934d79821aaaa4");
if(paid)assert.ok(process.env.OPENAI_API_KEY);
const cfg=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8").split(/^\[vars\]\s*$/m)[1].split(/^\[/m)[0];
const vars=Object.fromEntries([...cfg.matchAll(/^([A-Z_0-9]+)\s*=\s*"([^"]*)"\s*$/gm)].map(([,k,v])=>[k,v]));
assert.equal(vars.OPENAI_MODEL,"gpt-6-luna");
assert.equal(vars.BOUNDED_GOALS,"true");
assert.equal(vars.API_BUDGET_ENABLED,"true");
const {tick}=await loadWorldWorker();
const {WORLD_OBJECTS}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
const {beginSketch,drawStrokes}=await importTypeScript(new URL("../src/sketchbook.ts",import.meta.url));
const NativeDate=Date,send=fetch,nativeLog={log:console.log,error:console.error,warn:console.warn};
const clock=new DatabaseSync(":memory:");
const start=Date.parse("2026-12-17T10:00:00Z");
const cap=100000,turns=12,cadence=120000;
let ms=start,spent=0,held=0,stop=null;
const arms=[];
const initialRequests=new Map();
const actionName=x=>typeof x==="string"&&/^[A-Za-z_]{1,45}$/.test(x)?x:null;
const durable=new Set(["TERMINAL_DRAFT_SAVED","SKETCH_STARTED","SKETCH_DRAWN","SKETCH_FINISHED","GALLERY_ARTWORK_HUNG","PLANT_SEED_OK","WATER_PLOT_OK","HARVEST_CROP_OK","FLOWERS_PICKED","SELL_ITEM_OK"]);
const goals={
  rest:"Pause after hanging the finished quiet garden nook sketch; leave the settled moment without inventing another task.",
  project:"Relieve critical hunger with the amber fruit, then reassess.",
  sketch:"Finish the sketch of the quiet garden nook and hang it in the gallery.",
};

async function makeFixture(scenario,DB,db){
  const nook=WORLD_OBJECTS.find(o=>o.id==="garden_nook_001");
  assert.ok(nook);
  db.prepare("UPDATE world_position SET x=?,y=? WHERE id=1").run(nook.x,nook.y+1);
  let ids=[],action,lines,event,bounded=null,sketchId=null;
  if(scenario==="project"){
    db.prepare("INSERT INTO nimo_projects(id,title,objective,next_step,progress_note,status) VALUES(2,?,?,?,?,?)")
      .run("Garden notes","Record useful garden observations.","Wait for a genuinely new observation.","This is paused for now.","paused");
    action="update_project";event="PROJECT_NOTES_EDITED";
    lines=Array(5).fill("Edited notes for project #2. Status remains paused.");
  }else if(scenario==="rest"){
    action="rest";event="RESTED";
    lines=Array(5).fill("RESTED: Sat quietly on the garden nook bench.");
  }else{
    db.exec("INSERT INTO nimo_sketchbook VALUES(1,'2026-12-16','fixture')");
    await beginSketch(DB,"Quiet garden nook","Sketch the trees behind the bench.");
    sketchId=db.prepare("SELECT id FROM nimo_sketches").get().id;
    const strokes=[[[90,155],[91,84],[85,58]],[[115,150],[113,94],[120,64]],[[71,151],[109,151],[145,154]]]
      .map(points=>({points,width:3,color:"#556644"}));
    await drawStrokes(DB,sketchId,strokes);
    action="draw_strokes";event="SKETCH_DRAWN";
    lines=[`Added 1 pencil stroke to sketch #${sketchId}; total 1.`,`Added 2 pencil strokes to sketch #${sketchId}; total 3.`];
  }
  const goal=goals[scenario], since=1010;
  const attempts=lines.map((content,i)=>{
    const id=Number(db.prepare("INSERT INTO events(kind,action,content,created_at) VALUES('tool',?,?,?)")
      .run(event,content,new Date(start-(lines.length-i)*cadence).toISOString()).lastInsertRowid);
    ids.push(id);
    return {action,status:scenario==="project"?"unchanged":"observed",eventId:id,outcome:content,tick:since+i,intentionSince:since};
  });
  if(scenario==="sketch")bounded={goal,contract:{outcomes:["draw","finish_sketch","hang_art"],stopAfter:6,at:null},
    evidence:[ids.at(-1)],withoutProgress:0};
  db.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.boundedGoal',json(?),'$.intentionProgress',json(?),'$.tickCount',1015,'$.lastTick',?,'$.emotions.hunger',?,'$.currentActivity',?),next_tick=?")
    .run(goal,JSON.stringify(bounded),JSON.stringify({since,attempts,lastTransition:null}),
      new Date(start-cadence).toISOString(),scenario==="project"?.38:.25,action,new Date(start).toISOString());
  return {event,sketchId};
}
function setClock(db){
  for(const fn of ["strftime","datetime","date","time","unixepoch","julianday"]){
    const offset=fn==="strftime"?1:0;
    db.function(fn,{varargs:true},(...args)=>{
      if(args.length===offset||args[offset]==="now")args[offset]=new Date(ms).toISOString();
      return clock.prepare("SELECT "+fn+"("+args.map(()=>"?").join(",")+") AS v").get(...args).v;
    });
  }
  db.function("current_timestamp",()=>new Date(ms).toISOString().slice(0,19).replace("T"," "));
}
function firstCheck(scenario,aggregate,payload){
  const ctx=JSON.parse(payload.input.at(-1).content),{intentionProgress,...same}=ctx;
  const {attempts,recentAttempts,...progress}=intentionProgress;
  const comparable={...payload,input:[...payload.input.slice(0,-1),{...payload.input.at(-1),content:{...same,intentionProgress:progress}}]};
  if(initialRequests.has(scenario))assert.deepEqual(comparable,initialRequests.get(scenario));
  else initialRequests.set(scenario,comparable);
  assert.equal(ctx.recentExperiences.length,1);
  assert.equal(!!recentAttempts,aggregate);
  assert.equal(Array.isArray(attempts),!aggregate);
  const counts=aggregate?recentAttempts.byAction:Object.fromEntries([...new Set(attempts.map(a=>a.action))].map(name=>[name,attempts.filter(a=>a.action===name).length]));
  assert.equal(counts[{rest:"rest",project:"update_project",sketch:"draw_strokes"}[scenario]],scenario==="sketch"?2:5);
}
function summarize(scenario,rows,sketch){
  let current=0,longest=0;
  const loop=scenario==="rest"?"rest":scenario==="project"?"update_project":null;
  const noChange=r=>r.action===loop&&(loop==="rest"||!r.events.includes("PROJECT_UPDATED"));
  for(const row of rows){current=noChange(row)?current+1:0;longest=Math.max(current,longest);}
  const verified=rows.filter(r=>r.events.some(e=>durable.has(e)));
  return {loopAttempts:loop?rows.filter(noChange).length:0,longestLoop:longest,
    firstNewOutcome:verified.length?{turn:verified[0].turn,events:verified[0].events.filter(e=>durable.has(e))}:null,
    meals:rows.filter(r=>r.events.includes("EAT_OK")).length,
    writes:rows.filter(r=>r.events.includes("WRITE_OK")).length,
    originalGoalCompleted:rows.some(r=>r.closed==="completed"&&r.original),
    originalGoalStalled:rows.some(r=>r.closed==="stalled"&&r.original),
    sketchStatus:sketch?.status??null,sketchMarks:sketch?.stroke_count??null,originalSketchHung:sketch?.hung??null,
    galleryHang:rows.some(r=>r.events.includes("GALLERY_ARTWORK_HUNG"))};
}
async function run(scenario,aggregate){
  ms=start;
  const {DB,sqlite:db}=isolatedWorld();
  setClock(db);
  const fixture=await makeFixture(scenario,DB,db);
  const env={...vars,DB,OPENAI_API_KEY:"isolated",AGGREGATE_GOAL_PROGRESS:String(aggregate),
    ARCHIVES:{get:async k=>k==="config/world-prompt-20261215-v2.txt"?
      {size:prompt.length,arrayBuffer:async()=>Uint8Array.from(prompt).buffer}:null,put:async()=>{}},
    WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
  const state=()=>JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
  const requests=[],rows=[];
  let call=null,outcome=null,nextModel=start;
  globalThis.fetch=async(url,init)=>{
    const p=JSON.parse(init.body);
    if(String(url)!=="https://api.openai.com/v1/responses"||p.model!==vars.OPENAI_MODEL||
      !p.prompt_cache_options||p.tools?.[0]?.name!=="decide_turn"||call||held){stop="unexpected_request";throw Error("Unsupported request");}
    if(requests.length>=turns)throw Error("Turn limit");
    if(!requests.length){
      try{firstCheck(scenario,aggregate,p);}catch(e){stop="fixture_mismatch";if(!paid)nativeLog.error(e);throw e;}
    }
    const r=db.prepare("SELECT id,reserved FROM api_budget_calls WHERE purpose='cognition' AND status='reserved' ORDER BY rowid DESC LIMIT 1").get();
    if(!r||!Number.isSafeInteger(r.reserved)||r.reserved<=0||spent+r.reserved>cap){stop="cap";throw Error("Replay allowance reached");}
    held=r.reserved;call={id:r.id};requests.push(call);
    if(paid)return send(url,{...init,redirect:"error",headers:{...init.headers,Authorization:"Bearer "+process.env.OPENAI_API_KEY},signal:AbortSignal.timeout(45000)});
    const args={now:{action:"remember",text:"Offline fixture probe.",intentDisposition:"keep"},next:[],doneWhen:null};
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}],usage:{input_tokens:6900,output_tokens:100}});
  };
  console.log=(tag,raw)=>{if(tag==="NIMO_DECISION_OUTCOME")outcome=JSON.parse(raw);};
  console.warn=console.error=()=>{};
  try{
    for(let i=0;i<1500&&!stop&&ms-start<40*60000;i++){
      const pre=state();
      if(requests.length>=turns&&!pre.actionSequence)break;
      if(!pre.actionSequence&&ms<nextModel)db.prepare("UPDATE world SET next_tick=? WHERE id=1 AND next_tick<?")
        .run(new Date(nextModel).toISOString(),new Date(nextModel).toISOString());
      const max=db.prepare("SELECT max(id) AS n FROM events").get().n;
      call=outcome=null;
      const r=await tick(env,false);
      if(call){
        nextModel=ms+cadence;
        const ch=db.prepare("SELECT charged,status FROM api_budget_calls WHERE id=?").get(call.id);
        delete call.id;
        call.result=r.status;
        if(ch?.status!=="settled"||ch.charged>held)stop??="unsettled";
        else{call.charge=ch.charged;spent+=ch.charged;held=0;}
      }
      const post=state();
      const events=db.prepare("SELECT action,content FROM events WHERE id>? AND kind='tool' ORDER BY id").all(max)
        .filter(e=>actionName(e.action)).map(e=>e.action==="SKETCH_FINISHED"&&outcome?.arguments?.status==="abandoned"?"SKETCH_ABANDONED":e.action);
      if(call||outcome||events.length){
        const resolved=post.tickCount!==pre.tickCount&&post.lastBoundedGoal?.tick===post.tickCount?post.lastBoundedGoal:null;
        rows.push({turn:requests.length,action:actionName(outcome?.tool??outcome?.action),failed:outcome?.failed??null,
          queued:!call,result:r.status,events,closed:resolved?.status??null,original:resolved?.goal===goals[scenario],goalChanged:pre.currentGoal!==post.currentGoal});
      }
      const due=Date.parse(db.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick);
      ms=r.status==="action_in_progress"?ms+3000:Math.max(ms+1000,Math.min(due||0,ms+60000));
    }
    const sketch=fixture.sketchId?db.prepare("SELECT status,stroke_count FROM nimo_sketches WHERE id=?").get(fixture.sketchId):null;
    if(sketch)sketch.hung=!!db.prepare("SELECT 1 FROM events WHERE action='GALLERY_ARTWORK_HUNG' AND content LIKE ? LIMIT 1")
      .get("Hung finished drawing #"+fixture.sketchId+" on%");
    return {scenario,arm:aggregate?"aggregate":"control",calls:requests.length,rejected:requests.filter(x=>x.result==="model_error").length,
      charged:requests.reduce((n,x)=>n+(x.charge??0),0),complete:requests.length===turns&&!stop,...summarize(scenario,rows,sketch),rows};
  }finally{Object.assign(console,nativeLog);globalThis.fetch=send;db.close();}
}
globalThis.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[ms]));}static now(){return ms;}};
try{
  for(const [scene,order] of [["rest",[false,true]],["project",[true,false]],["sketch",[false,true]]])
    for(const aggregate of order){
      if(!stop)arms.push(await run(scene,aggregate));
    }
}catch(e){stop??="runner_error";if(!paid)console.error(e);}
finally{globalThis.Date=NativeDate;clock.close();}
process.stdout.write("NIMO_AGG_TRIAL "+JSON.stringify({mode:paid?"paid":"offline",turns,cap,spent,held,stop,arms})+"\n");
if(stop||arms.length!==6||arms.some(a=>!a.complete))process.exitCode=2;
