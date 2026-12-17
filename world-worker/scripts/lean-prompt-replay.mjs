// Private, matched test. Only redacted action/outcome metrics leave the runner.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash,createCipheriv,publicEncrypt,randomBytes,constants} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {importSnapshot} from "./snapshot-experiment.mjs";
import {isolatedWorld,loadWorldWorker,sqliteAdapter} from "./isolated-world.mjs";

import {importTypeScript} from "../tests/import-typescript.mjs";

const [snapshot,promptPath,capturedAt,mode]=process.argv.slice(2);
const paid=mode==="--paid";
assert.ok(snapshot && promptPath && Number.isFinite(Date.parse(capturedAt)));
if(paid)assert.ok(process.env.OPENAI_API_KEY);
const synthetic=snapshot==="--offline-fixture";
assert.ok(synthetic, "This replay uses synthetic fixtures only");
const bytes=synthetic?Buffer.from("synthetic-rest-loop"):readFileSync(snapshot), prompt=readFileSync(promptPath);
const hash=val=>createHash("sha256").update(val).digest("hex");
assert.equal(hash(prompt),"64708d30f643012ddce1d4389df36efb78fb37a2e653278c3f934d79821aaaa4");
const config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8").split(/^\[vars\]\s*$/m)[1].split(/^\[/m)[0];
const vars=Object.fromEntries([...config.matchAll(/^([A-Z_0-9]+)\s*=\s*"([^"]*)"\s*$/gm)].map(([,k,v])=>[k,v]));
assert.equal(vars.OPENAI_MODEL,"gpt-6-luna");
assert.equal(vars.API_BUDGET_ENABLED,"true");
assert.equal(vars.BOUNDED_GOALS,"true");
const {tick}=await loadWorldWorker();
const realDate=Date,send=fetch;
const output={log:console.log,warn:console.warn,error:console.error};
const clock=new DatabaseSync(":memory:");
const start=Date.parse(capturedAt),windowMs=20*60000,cadenceMs=120000,cap=100000;
const arms=[],samples={},schemas=new Map();
const levels=[.72,.25,.50,.95],locations=["nook","away"];
const variants=[["original",false,false],["lean_prefix",true,false],["context_only",false,true],["combined",true,true]];
let now=start,spent=0,held=0,stop=null,phase="init";
const productive=new Set(["SKETCH_STARTED","SKETCH_DRAWN","SKETCH_FINISHED","GALLERY_ARTWORK_HUNG","TERMINAL_DRAFT_SAVED","HARVEST_CROP_OK","WATER_PLOT_OK","PLANT_SEED_OK","ORACLE_ASK","WRITE_OK","PROJECT_CREATED","PROJECT_UPDATED"]);

async function run(name,timed,energy,startingEnergy,leanPrefix,leanContext,scene,location){
  now=start;
  const db=synthetic?isolatedWorld().sqlite:importSnapshot(bytes.toString("utf8"));
  if(synthetic) {
    const nook=db.prepare("SELECT id FROM world_position WHERE id=1").get();
    assert.ok(nook);
    const {WORLD_OBJECTS,START_POSITION,isWalkable}=await importTypeScript(new URL("../../shared/world-model/world-map.ts",import.meta.url));
    const bench=WORLD_OBJECTS.find(o=>o.id==="garden_nook_001");
    const position=location==="nook"?{x:bench.x,y:bench.y+1}:START_POSITION;
    assert.ok(isWalkable(position));
    db.prepare("UPDATE world_position SET x=?,y=? WHERE id=1").run(position.x,position.y);
    db.prepare("UPDATE events SET created_at=?").run(new Date(start-240000).toISOString());
    db.prepare("UPDATE world_settings SET hunger_rate=0").run();
    db.prepare("UPDATE world SET next_tick=?,state=json_set(state,'$.lastTick',?,'$.currentGoal',?,'$.emotions.hunger',0.4) WHERE id=1").run(new Date(start).toISOString(),new Date(start-120000).toISOString(),"Address critical hunger with the amber fruit already gathered.");
    db.prepare("INSERT INTO events(kind,action,content,created_at) VALUES(?,?,?,?)").run("tool","EAT_OK","Amber fruit raised fullness by 35 points.",new Date(start-120000).toISOString());
  }
  const state=()=>JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
  db.prepare("UPDATE world SET state=json_set(state,'$.emotions.energy',?) WHERE id=1").run(startingEnergy);
  db.prepare("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.57) WHERE id=1").run();
  const before=state(),rows=[],calls=[];
  const position=db.prepare("SELECT x,y FROM world_position WHERE id=1").get();
  const initial={tick:before.tickCount,event:db.prepare("SELECT max(id) AS id FROM events").get().id,
    energyPercent:Math.round(before.emotions.energy*100),fullnessPercent:Math.round((1-before.emotions.hunger)*100),
    hasGoal:!!before.currentGoal,hasContract:!!before.boundedGoal,position};
  assert.equal(db.prepare("SELECT autonomous_enabled FROM world_control WHERE id=1").get().autonomous_enabled,1);
  assert.ok(!before.restPause,"Live input must not already have experimental rest state");
  assert.equal(db.prepare("SELECT count(*) n FROM api_budget_stop").get().n,0,"Do not replay past an active safety stop");
  // A trial has its own approved 10p, not the production money already spent.
  // Reset only copied accounting and a paced wait; all three starts are identical.
  db.exec("DELETE FROM api_budget_calls WHERE purpose='cognition'; DELETE FROM api_budget_totals WHERE purpose='cognition';");
  const budgetPause=before.budgetPause;
  if(budgetPause?.status==="paced"){
    db.prepare("UPDATE world SET state=json_remove(state,'$.budgetPause'),next_tick=? WHERE id=1")
      .run(new Date(start).toISOString());
  } else assert.ok(!budgetPause,"Unexpected budget pause");
  now=start;
  let request=null, outcome=null, pauseSeconds=0, budgetWaits=0,nextModelAt=start;
  try{
    for(const fn of ["strftime","datetime","date","time","unixepoch","julianday"]){
      const offset=fn==="strftime"?1:0;
      db.function(fn,{varargs:true},(...args)=>{
        if(args.length===offset||args[offset]==="now")args[offset]=new Date(now).toISOString();
        return clock.prepare("SELECT "+fn+"("+args.map(()=>"?").join(",")+") AS v").get(...args).v;
      });
    }
    db.function("current_timestamp",()=>new Date(now).toISOString().slice(0,19).replace("T"," "));
    const env={...vars,DB:sqliteAdapter(db),OPENAI_API_KEY:"isolated",TIMED_REST:String(timed),WORK_ENERGY:String(energy),LEAN_WORLD_PROMPT:String(leanPrefix),LEAN_DECISION_CONTEXT:String(leanContext),
      ARCHIVES:{get:async k=>k==="config/world-prompt-20261215-v2.txt"?
        {size:prompt.length,arrayBuffer:async()=>Uint8Array.from(prompt).buffer}:null,put:async()=>{}},
      WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
    globalThis.fetch=async(url,init)=>{
      const payload=JSON.parse(init.body);
      if(String(url)!=="https://api.openai.com/v1/responses"||payload.model!==vars.OPENAI_MODEL||
         !payload.prompt_cache_options||!["decide_turn","reply"].includes(payload.tools?.[0]?.name)||request||held){
        stop="unexpected_request"; throw Error("Unsupported replay request");
      }
      const reserve=db.prepare("SELECT id,reserved FROM api_budget_calls WHERE purpose='cognition' AND status='reserved' ORDER BY rowid DESC LIMIT 1").get();
      if(!reserve||!Number.isSafeInteger(reserve.reserved)||reserve.reserved<=0||spent+reserve.reserved>cap){
        stop="cap"; throw Error("Replay allowance reached");
      }
      const context=JSON.parse(payload.input.findLast(m=>m.role==="user").content);
      const prefix=payload.input?.[0]?.content?.[0]?.text;
      if(typeof prefix!=="string" || (!prefix.startsWith(prompt.toString("utf8").trim()))!==leanPrefix ||
        Object.hasOwn(context.needsPercent??{},"energy")!==leanContext ||
        payload.reasoning?.effort!=="low" || payload.tools?.length<1){
        stop="wrong_prompt_or_model";throw Error("Replay variant did not match");
      }
      if(leanContext&&Object.hasOwn(context,"rest")) {stop="rest_context_present";throw Error("Dedicated rest context is still present");}
      if((!!context.rest)!==(timed&&!leanContext)||Object.hasOwn(context.rest??{},"energyPercent")!==(energy&&!leanContext)){
        stop="wrong_arm"; throw Error("Replay flag mismatch");
      }
      const requestEnergy=context.needsPercent?.energy??context.rest?.energyPercent??null;
      if(calls.length===0){
        const schema=JSON.stringify(payload.tools);
        if(schemas.has(scene))assert.equal(schema,schemas.get(scene),"Matched arms must retain the same schema");
        else schemas.set(scene,schema);
        assert.equal(requestEnergy,Math.round(startingEnergy*100));
      }
      if(leanPrefix){
        assert.ok(prefix.includes("Energy ranges from 0 to 100. Actions can consume energy; resting restores it."));
        assert.doesNotMatch(payload.input[1].content,/Rest lasts|Rest starts|nook restores|pause without another decision/i);
      }
      held=reserve.reserved;
      request={id:reserve.id,seconds:(now-start)/1000,hash:hash(init.body),hasGoal:!!context.currentIntention,
        hasContract:!!context.goalLimit,restFeedback:!!context.rest?.blockedReason,energy:requestEnergy,restAvailable:context.availability?.availableHere?.includes("rest")??false,
        recent:context.recentExperiences?.[0]?.action??null,priorRestAttempts:context.intentionProgress?.attempts?.filter(a=>a.action==="rest").length??0};
      calls.push(request);
      if(paid){
        const response=await send(url,{...init,redirect:"error",headers:{...init.headers,Authorization:"Bearer "+process.env.OPENAI_API_KEY},signal:AbortSignal.timeout(45000)});
        const raw=await response.clone().text();
        if(response.ok){
          const parsed=JSON.parse(raw);
          request.usage=parsed.usage;
          if(parsed.usage && !samples[name])samples[name]={scene,request:init.body,response:raw};
        }
        return response;
      }
      const choice=calls.length===1&&context.availability?.availableHere?.includes("rest")?{choice:{action:"rest"},goal:context.currentIntention,intentDisposition:"keep"}:
        {action:"remember",text:"Offline harness probe",intentDisposition:"keep"};
      return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:choice,next:[],doneWhen:null})}],usage:{input_tokens:4000,input_tokens_details:{cached_tokens:1800},output_tokens:80}});
    };
    console.log=(tag,raw)=>{if(tag==="NIMO_DECISION_OUTCOME")outcome=JSON.parse(raw);};
    console.warn=console.error=()=>{};
    let i=0;
    for(;i<2000&&now<start+windowMs&&!stop;i++){
      const pre=state();
      // Preserve the observed two-minute live decision rhythm. Journeys, queue
      // steps, and rest interruptions still run on their own clock.
      if(!pre.actionSequence&&now<nextModelAt){
        db.prepare("UPDATE world SET next_tick=? WHERE id=1 AND next_tick<?")
          .run(new Date(nextModelAt).toISOString(),new Date(nextModelAt).toISOString());
      }
      const last=db.prepare("SELECT max(id) AS id FROM events").get().id;
      request=outcome=null;
      const result=await tick(env,false);
      if(result.status==="budget_wait")budgetWaits++;
      const post=state();
      const events=db.prepare("SELECT action FROM events WHERE id>? AND kind='tool' ORDER BY id").all(last).map(e=>e.action)
        .filter(x=>typeof x==="string"&&/^[A-Z_]{1,45}$/.test(x));
      if(request){
        nextModelAt=now+cadenceMs;
        const charge=db.prepare("SELECT charged,status FROM api_budget_calls WHERE id=?").get(request.id);
        delete request.id;
        request.result=result.status;
        if(charge?.status!=="settled"||charge.charged>held){stop??="unsettled";}
        else{spent+=charge.charged;held=0;request.micropounds=charge.charged;}
      }
      if(outcome||events.length||request){
        const done=post.lastBoundedGoal?.tick===post.tickCount&&pre.tickCount!==post.tickCount?post.lastBoundedGoal.status:null;
        rows.push({seconds:(now-start)/1000,action:outcome?.tool??outcome?.action??null,failed:outcome?.failed??null,
          result:result.status,events,done,hasGoal:!!post.currentGoal,goalChanged:pre.currentGoal!==post.currentGoal,
          ...(energy?{energy:Math.round(post.emotions.energy*100)}:{})});
      }
      if(result.status==="sleeping"){stop="sleeping";break;}
      const due=Date.parse(db.prepare("SELECT next_tick FROM world WHERE id=1").get().next_tick);
      const next=Math.min(start+windowMs,result.status==="action_in_progress"?now+3000:Math.max(now+1000,Math.min(due||0,now+60000)));
      if(post.restPause)pauseSeconds+=Math.max(0,Math.min(next,Date.parse(post.restPause.until))-now)/1000;
      now=next;
    }
    const first=rows.findIndex(r=>r.events.includes("RESTED")||r.events.includes("REST_BLOCKED"));
    const followed=first<0?null:rows.slice(first+1).find(r=>r.events.some(e=>productive.has(e)));
    return {name,scene,initial,seconds:(now-start)/1000,finished:now>=start+windowMs&&calls.length>0&&!stop,calls:calls.length,
      charge:calls.reduce((a,c)=>a+(c.micropounds??0),0),budgetWaits,pauseSeconds,
      restAttempts:rows.filter(r=>r.action==="rest").length,rests:rows.filter(r=>r.events.includes("RESTED")).length,
      refused:rows.filter(r=>r.events.includes("REST_BLOCKED")).length,closures:rows.filter(r=>r.done==="completed").length,
      setAside:rows.filter(r=>r.done==="stalled").length,
      nextProgress:followed?{seconds:followed.seconds-rows[first].seconds,events:followed.events.filter(e=>productive.has(e))}:null,
      rows,requests:calls};
  }finally{globalThis.fetch=send;Object.assign(console,output);db.close();}
}
globalThis.Date=class extends realDate{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}};
try{
  for(const level of levels)for(const location of locations){
    const scene=location+"_"+Math.round(level*100);
    for(const [name,prefix,context] of variants){
      if(stop)break;
      phase=scene+":"+name;arms.push(await run(name,true,true,level,prefix,context,scene,location));
    }
  }
}catch(e){
  stop??="runner_error";
  if(!paid)console.error(e);
}finally{globalThis.Date=realDate;clock.close();}
process.stdout.write("NIMO_REST_REPLAY "+JSON.stringify({mode:paid?"paid":"offline",capturedAt,snapshot:hash(bytes),cadenceMs,cap,spent,held,phase,stop,arms})+"\n");
if(paid&&Object.keys(samples).length){
  const key=randomBytes(32),iv=randomBytes(12);
  const enc=createCipheriv("aes-256-gcm",key,iv);
  const ct=Buffer.concat([enc.update(JSON.stringify(samples)),enc.final()]);
  const b=x=>x.toString("base64url");
  const wrapped=publicEncrypt({key:process.env.NIMO_RESULTS_PUBLIC_KEY,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:"sha256"},key);
  writeFileSync(process.env.NIMO_CAPTURE_PATH,JSON.stringify({key:b(wrapped),iv:b(iv),tag:b(enc.getAuthTag()),payload:b(ct)}),{mode:0o600});
}
if(stop||arms.length!==levels.length*locations.length*variants.length||(paid&&Object.keys(samples).length!==variants.length)||arms.some(a=>!a.finished))process.exitCode=2;

