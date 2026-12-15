import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {isolatedWorld,loadWorldWorker,sqliteAdapter} from "./isolated-world.mjs";
import {DatabaseSync,backup} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const fixture=JSON.parse(readFileSync(new URL("./fixtures/goal-review-morning.json",import.meta.url)));
const args=process.argv.slice(2), paid=args.includes("--paid"), output=args.find(x=>!x.startsWith("--"))??"/tmp/nimo-goal-review-results.json";
const limit=paid?10:4, cap=100000;
const key=process.env.OPENAI_API_KEY;
if(paid&&(!key||process.env.GOAL_REVIEW_CAP_MICROPOUNDS!=="100000"))throw Error("Paid run requires configured key and explicit 10p cap");
const {tick}=await loadWorldWorker();
const fetchReal=globalThis.fetch, RealDate=Date;
const nowMs=RealDate.parse(fixture.at);
const noop=()=>{};
const capture=console.log.bind(console);
const fail=console.error.bind(console);
console.log=noop;console.warn=noop;console.error=noop;
const report={paid,decisionsPerArm:limit,spendMicropounds:0,arms:[]};
const directory=mkdtempSync(join(tmpdir(),"nimo-goal-review-"));
const syntheticGoal="Find a quiet view worth turning into a study of light and shade";
function seed(scenario){
  const {sqlite}=isolatedWorld();
  const write=sqlite.prepare("INSERT INTO events(id,created_at,kind,action,content) VALUES(?,?,'tool',?,?)");
  const food=scenario==="morning-food";const unfinished=scenario==="unfinished-sketch";const start=food?fixture.position:{x:2,y:7};
  const source=food?fixture.at:"synthetic";
  let attempts;
  if(food){
    attempts=fixture.attempts.map(a=>({...a,intentionSince:fixture.since}));
    for(const [i,a] of attempts.entries()){
      const action=a.action==="eat_fruit"?"EAT_OK":a.action==="pick_fruit"?"PICK_OK":"TRAVEL_OK";
      const content=a.eventId===fixture.lastMeal.id?"Ate amber fruit. Fullness 81.25% → 100% (+18.75 percentage points).":a.outcome??
        (action==="PICK_OK"?"PICK OK: amber from tree_001 (inventory capacity 9).":"TRAVEL OK: beside tree_001 at (2, 3); previously visited tile.");
      write.run(a.eventId,new RealDate(nowMs-(5-i)*90_000).toISOString(),action,content);
    }
    for(const t of fixture.food.trees){
      sqlite.prepare("UPDATE world_food_trees SET stock=?,last_seen_stock=?,seen_fruit=?,last_inspected_at=? WHERE id=?")
        .run(t.last_seen_stock,t.last_seen_stock,t.seen_fruit,fixture.at,t.id);
    }
  }else{
    const observations=["West path: the hedge casts a thin shadow across the grass.",
      "Nook: the bench is in shade and the grass in front is bright.",
      "Nook: the bench is in shade and the grass in front is bright.",
      "Nook: the bench is in shade and the grass in front is bright."];
    attempts=observations.map((content,i)=>{
      const id=100+i;
      write.run(id,new RealDate(nowMs-(4-i)*90_000).toISOString(),"INSPECT_OK",content);
      return {tick:20+i,action:"inspect",status:i>=2?"unchanged":"observed",eventId:id,outcome:content,intentionSince:20,
        effect:{kind:"inspection",target:i?"garden_nook_001":"west_path",comparison:i>=2?"unchanged":"first"}};
    });
  }
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(start.x-1,start.y-1);
  const goal=food?fixture.goal:unfinished?"Finish the light-and-shade study and hang it in the gallery":syntheticGoal;
  const progress={since:food?fixture.since:20,lastTransition:null,attempts,familiarExplorationAttempts:8};
  // Use a moderate unchanged clock rate for both arms; synthetic food needs
  // are not the subject of the non-food test. Morning state is reconstructed
  // from the archived request, not a claimed bit-for-bit historical D1 backup.
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.tickCount',?,'$.emotions.hunger',?,'$.lastTick',?,'$.intentionProgress',json(?)),next_tick=?").run(
    goal,attempts.at(-1).tick,food?1-fixture.fullness/100:0.05,fixture.at,JSON.stringify(progress),fixture.at);
  if(!food){
    sqlite.exec("UPDATE world_settings SET hunger_rate=0; INSERT INTO nimo_sketchbook VALUES(1,'2026-12-14','fixture')");
    if(unfinished){
      sqlite.prepare("INSERT INTO nimo_sketches(title,intention,status,stroke_count,strokes_json) VALUES(?,?,'drawing',1,?)")
        .run("Light-and-shade study","Finish the study and hang it in the gallery",JSON.stringify([{points:[[20,120],[80,99]],color:"#6e7968",width:2}]));
    }
  }
  return {sqlite,source,goal};
}
async function runArm(path,scenario,treatment,goal,source){
  const sqlite=new DatabaseSync(path);const DB=sqliteAdapter(sqlite);
  const arm={scenario,treatment,source,snapshotSha256:createHash("sha256").update(readFileSync(pathBefore)).digest("hex"),attempts:[],tools:[],completed:0};
  report.arms.push(arm);
  let sim=nowMs,calls=0,last=0,nextModelAt=nowMs,submittedAssessment=null;
  globalThis.Date=class extends RealDate{constructor(...a){a.length?super(...a):super(sim);}static now(){return sim;}};
  globalThis.fetch=async(url,init)=>{
    const p=JSON.parse(init.body);
    assert.equal(String(url),"https://api.openai.com/v1/responses");assert.equal(p.model,"gpt-6-luna");
    assert.ok(calls<limit,"Decision limit");
    const c=JSON.parse(p.input.split("\n\n")[1]);
    assert.equal(Boolean(c.goalCompletion),treatment,"Treatment must reach actual model envelope");
    // Count complete serialized input locally before each call, using the
    // existing 6k decision ceiling. Reserve at worst known rate with framing.
    if(encode){
      const n=encode.encode(init.body).length;
      assert.ok(n+200<=6000,"Prompt exceeds 6,000-token estimate with framing");
    }
    const reserve=Math.ceil((6200*0.25+p.max_output_tokens*0.50)*1.25);
    if(paid&&report.spendMicropounds+reserve>cap)throw Error("Experiment cap reached before next call");
    ++calls;last=0;
    if(!paid){
      const now={action:"remember",text:"A verified detail.",intentDisposition:"keep"};
      const args={now,next:[]};
      if(treatment){
        args.doneWhen=c.goalCompletion.criteria?null:"Record one verified result that meets the current aim.";
        args.goalAssessment=c.goalCompletion.reviewDue?{status:"unmet",nextEvidence:"Observe a distinct detail.",evidenceIds:[]}:null;
        if(scenario==="abstract-study"&&calls===1){
          args.now={choice:{action:"start_sketch",title:"Quiet edge",intention:"Study the hedge light",paper:null},
            goal:"A replacement without evidence",intentDisposition:"keep"};
          args.goalAssessment={status:"met",nextEvidence:null,evidenceIds:[99999999]};
        }
        if(calls===4&&scenario!=="unfinished-sketch"&&c.citableEvidence?.intention?.length){
          args.goalAssessment={status:"met",nextEvidence:null,evidenceIds:[c.citableEvidence.intention[0]]};
        }
      }
      return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(args)}],usage:{input_tokens:5000,output_tokens:90}});
    }
    report.spendMicropounds+=reserve;
    const response=await fetchReal(url,init);
    const body=await response.clone().json().catch(()=>null);
    const u=body?.usage;
    try{
      const submitted=JSON.parse(body?.output?.find(x=>x.type==="function_call")?.arguments??"{}").goalAssessment?.status;
      submittedAssessment=["met","unmet","uncertain"].includes(submitted)?submitted:null;
    }catch{submittedAssessment=null;}
    if(u&&Number.isSafeInteger(u.input_tokens)&&Number.isSafeInteger(u.output_tokens)){
      const conservative=Math.ceil((u.input_tokens*0.25+u.output_tokens*0.50)*1.25);
      report.spendMicropounds+=conservative-reserve;last=conservative;
      assert.ok(report.spendMicropounds<=cap,"Reported usage crossed conservative cap");
    }
    return response;
  };
  const env={DB,OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:paid?key:"offline",
    EXPERIMENT_GOAL_REVIEW:String(treatment),STABLE_TRAVEL_PILOT:"true",ACTION_SEQUENCES:"true",
    INTEGRATED_ACTION_QUEUE:"true",FAST_ACTION_QUEUE:"true",INTENTION_PROGRESS:"true",
    EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",COMPACT_CONTEXT:"true",ACTION_OUTCOME_RECALL:"meals",
    REFLECTION_COMMITMENTS:"true",REFLECTION_FOLLOW_THROUGH:"true"};
  const state=()=>JSON.parse(sqlite.prepare("SELECT state FROM world").get().state);
  const since=sqlite.prepare("SELECT max(id) id FROM events").get().id;
  try{
    for(let i=0;i<80&&calls<limit;i++){
      const before=calls;
      const r=await tick(env,true);
      const w=state();
      if(calls>before){
        nextModelAt=sim+120000;
        const trace=sqlite.prepare("SELECT status,result,metadata FROM action_trace WHERE kind='decide' ORDER BY id DESC LIMIT 1").get();
        const meta=JSON.parse(trace?.metadata??"{}");
        const selected=/^Selected [A-Z_]+(?: \/ ([a-z_]+))?$/.exec(trace?.result??"");
        const receipts=sqlite.prepare("SELECT action,count(*) n FROM events WHERE id>? AND action IN ('SKETCH_STARTED','SKETCH_FINISHED','GALLERY_ARTWORK_HUNG','PICK_OK','EAT_OK','INSPECT_OK') GROUP BY action ORDER BY action").all(since);
        arm.attempts.push({status:r.status,receipts:receipts.map(x=>[x.action,x.n]),selection:selected?.[1]??selected?.[0]??null,
          failure:meta.reasonCode??null,retainedOriginalGoal:w.currentGoal===goal,
          hasCriteria:Boolean(w.experimentGoalReview?.criteria),assessment:w.experimentGoalReview?.lastAssessment?.status??null,
          citationCount:meta.goalAssessmentCitations??null,submittedAssessment,acceptedAssessment:meta.goalAssessment??null,reviewDropped:meta.goalReviewDropped??null,
          fullness:Math.round(100*(1-w.emotions.hunger)),costUpperMicropounds:last});
      }
      sim=w.actionSequence?sim+5000:Math.max(sim+5000,nextModelAt);
      if(!paid)assert.notEqual(r.status,"model_error");
    }
    assert.equal(calls,limit);
    arm.completed=calls;
    const events=sqlite.prepare("SELECT action,count(*) n FROM events WHERE id>? GROUP BY action ORDER BY action").all(since);
    arm.tools=events.map(x=>[x.action,x.n]);
    arm.originalGoalRetained=state().currentGoal===goal;
    if(!paid&&treatment){
      assert.ok(arm.attempts.some(x=>x.hasCriteria&&x.assessment==="unmet"));
      if(scenario==="abstract-study"){
        assert.equal(arm.attempts[0].reviewDropped,"invalid_review");
        assert.equal(arm.attempts[0].retainedOriginalGoal,true);
        assert.equal(arm.attempts[0].selection,"start_sketch");
        assert.ok(arm.tools.some(([action])=>action==="SKETCH_STARTED"));
      }
      if(scenario==="unfinished-sketch")assert.equal(arm.originalGoalRetained,true);
    }
  }finally{sqlite.close();}
  capture(scenario,treatment?"treatment":"control",arm.completed);
}
let encode,pathBefore;
try{
  if(paid){const {getEncoding}=await import("js-tiktoken");encode=getEncoding("o200k_base");}
  for(const scenario of ["morning-food","abstract-study","unfinished-sketch"]){
    const {sqlite,source,goal}=seed(scenario);
    pathBefore=join(directory,scenario+".sqlite");
    await backup(sqlite,pathBefore);sqlite.close();
    const {copyFileSync}=await import("node:fs");
    for(const treatment of [false,true]){
      const path=join(directory,scenario+"-"+treatment+".sqlite");copyFileSync(pathBefore,path);
      await runArm(path,scenario,treatment,goal,source);
    }
    globalThis.Date=RealDate;
  }
}catch(e){fail("Goal review replay halted:",e?.name);report.halted=true;process.exitCode=1;}
finally{globalThis.fetch=fetchReal;globalThis.Date=RealDate;writeFileSync(output,JSON.stringify(report,null,2),{mode:0o600});rmSync(directory,{recursive:true,force:true});}
