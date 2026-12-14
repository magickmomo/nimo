import {travelPreconditions} from "./stable-travel.mjs";
import {isolatedWorld,loadWorldWorker,sqliteAdapter} from "./isolated-world.mjs";
import {DatabaseSync,backup} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import assert from "node:assert/strict";
import {getEncoding} from "js-tiktoken";
const enc=getEncoding("o200k_base");
const worker=await loadWorldWorker();
const {tick,decisionResponseFormat}=worker;
const travelTrial=process.argv.includes("--travel");
const cap=Number(process.env.TRAVEL_TEST_CAP_PENCE??0);
if(travelTrial&&process.argv[2]==="paid")assert.ok(Number.isInteger(cap)&&cap>=1&&cap<=40);
const send=fetch,print=console.log,paid=process.argv[2]==="paid";
const dir=mkdtempSync(tmpdir()+"/nimo-");
const env={OPENAI_MODEL:"gpt-6-luna",OPENAI_API_KEY:"stub",WORKSHOP_WRITER:{fetch:async()=>Response.json({status:"saved"})}};
for(const key of "TERMINAL_ENABLED EXPERIMENT_ACCESS COMPACT_CONTEXT INTEGRATED_ACTION_QUEUE FAST_ACTION_QUEUE ACTION_SEQUENCES EVIDENCE_IDS_IN_CONTEXT STRUCTURED_THINKING INTENTION_PROGRESS REFLECTION_COMMITMENTS REFLECTION_FOLLOW_THROUGH ACTION_OUTCOME_RECORDING".split(" "))env[key]="true";
env.ACTION_OUTCOME_RECALL="meals";
let decision;
console.log=(k,v)=>{if(k==="NIMO_DECISION_OUTCOME")decision=JSON.parse(v)};
console.warn=console.error=()=>{};
const variants=req=>req.tools[0].parameters.properties.now.anyOf;
const name=v=>v.properties.action.enum[0];
const mental=["think","update_intention","remember","request","write_journal"];
function catalogue(req){
 const menu={tools:{includes:()=>true},restAtNook:true,saleQuote:{max:9},galleryChoices:[{id:1}]};
 for(const k of "travelObjectIds inspectDirections pickTreeIds flowerPatchIds flowerPlantDirections heldFlowerKinds heldFruit vendingItemIds inspectArtworkIds socialDraftSketchIds sketchIds projectIds gardenPlotIds waterPlotIds gardenSeedIds saleItems noteObjectIds".split(" "))menu[k]=[1];
 const schemas=decisionResponseFormat(menu,false).json_schema.schema.properties.toolCall.anyOf;
 const template=variants(req).find(v=>name(v)==="travel_to").properties;
 const all=schemas.filter(v=>v.properties).map(v=>{
  const {name:action,...args}=v.properties;
  for(const field of Object.values(args)){
   if(field.enum?.[0]===1)delete field.enum;
   if(field.anyOf?.[1]?.enum?.[0]===1)delete field.anyOf[1].enum;
  }
  const properties={action,...args,goal:template.goal,intentDisposition:template.intentDisposition};
  return {type:"object",properties,required:Object.keys(properties),additionalProperties:false};
 });
 const thoughts=structuredClone(variants(req).filter(v=>mental.includes(name(v))));
 thoughts.find(v=>name(v)==="update_intention").properties.operation.enum=["set","revise","abandon","complete"];
 return [...all,...thoughts];
}
// Factor identical per-action fields out of the alternatives for every arm.
function pack(choices){
 const physical=choices.filter(v=>!mental.includes(name(v)));
 const options=physical.map(v=>{
  const {goal,intentDisposition,...properties}=v.properties;
  return {...v,properties,required:Object.keys(properties)};
 });
 const {goal,intentDisposition}=physical[0].properties;
 const properties={choice:{anyOf:options},goal,intentDisposition};
 return [{type:"object",properties,required:Object.keys(properties),additionalProperties:false},
   ...choices.filter(v=>mental.includes(name(v)))];
}
let stableJSON;
let stable,spent=0,seq=0;
const arms=["filtered","line","stable",...(travelTrial?["travel"]:[])];
const goals=[null,"Make a small web page about the garden","Find out why leaves change colour in autumn"];
const clock=Date,start=Date.now();
let time=start;
globalThis.Date=class extends clock{constructor(...a){super(...(a.length?a:[time]))}static now(){return time}};
function mockResponse(now){
 return {output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now,next:[]})}]};
}

async function run(source,round,task,arm,live,check){
 const path=dir+"/copy";
 await backup(source,path);
 const db=new DatabaseSync(path),DB=sqliteAdapter(db);
 const row={arm,round,task,steps:[],calls:[]};
 try{
 for(let i=0;i<5;i++){
 time=start+i*30000;
 let failure,chosen,followUp,allowTravel;
 const travel=arm==="travel"?await travelPreconditions(worker,DB,db,time):null;
 if(check&&i===1)await check.interrupt?.(db);
 const queueTravel=check&&i===1?await travelPreconditions(worker,DB,db,time):travel;
 decision=null;
 globalThis.fetch=async(url,init)=>{
 try{
 assert.equal(String(url),"https://api.openai.com/v1/responses");
 const req=JSON.parse(init.body);
 assert.equal(req.model,env.OPENAI_MODEL);
 if(!live&&req.tools[0].name==="reply"){
   chosen="reply";
   return Response.json({output:[{type:"function_call",name:"reply",
     arguments:JSON.stringify({text:"Hello!",replyIntent:null,intentDisposition:"keep"})}]});
 }
 assert.equal(req.tools[0].name,"decide_turn");
 const offered=variants(req),names=offered.map(name);
 const targets=offered.find(v=>name(v)==="travel_to_object")?.properties.objectId.enum??[];
 const split=req.input.indexOf("\n\n{");
 const ctx=JSON.parse(req.input.slice(split+2));
 if(!i)assert.ok(targets.includes("terminal_001")&&targets.includes("oracle_001"));
 if(!stable)stable=catalogue(req);
 if(arm!=="filtered"){
 const here=names.join(",");
 let line="Capabilities depend on location and state. Available now: "+here+". Travel targets: "+targets.join(",")+". Terminal: write_code_draft. Oracle: ask_oracle. Plots: garden actions.";
 if(travel){
   const {reachable,blocked}=travel.availability(targets);
   line+=" You may also choose an action listed under travel included. It queues only the chosen action after travel. Travel included: "+
     (reachable.join(", ")||"none")+". Missing requirements: "+(blocked.join(" ")||"none")+".";
 }
 req.input=req.input.slice(0,split)+"\n\n"+JSON.stringify({availability:line,...ctx});
 }
 req.tools[0].parameters.properties.now.anyOf=pack(["stable","travel"].includes(arm)?stable:offered);
 if(["stable","travel"].includes(arm)){
   stableJSON??=JSON.stringify(req.tools);
   assert.equal(JSON.stringify(req.tools),stableJSON);
 }
 const schemaTokens=enc.encode(JSON.stringify(req.tools)).length;
 let n=enc.encode(req.input).length+schemaTokens;
 if(n>5750){
   const compact=JSON.parse(req.input.slice(split+2));
   for(const key of ["recentExperiences","latestThinking","workspace","recentMemories"]){
     if(n<=5750)break;
     delete compact[key];
     req.input=req.input.slice(0,split)+"\n\n"+JSON.stringify(compact);
     n=enc.encode(req.input).length+schemaTokens;
     row.compacted=true;
   }
 }
 if(!live)print("SIZE",arm,task,i,n,stable.length,JSON.stringify(req.tools).length);
 assert.ok(n<=5750,"size "+n);
 const next=task===2?"oracle_001":"terminal_001";
 const mock=check&&i===0?check.choice:i===0&&!travel?{action:"travel_to_object",objectId:next}:task===2?{action:"ask_oracle",question:"Why do leaves change colour?"}:{action:"write_code_draft",slug:"garden",indexHtml:"<p>Garden</p>",readme:"Garden example",stylesheet:null,script:null};
 let data;
 const offlineNow=check&&i>0?{choice:{action:"travel_to",x:5,y:5},goal:null,intentDisposition:"keep"}
   :{choice:mock,goal:null,intentDisposition:"keep"};
 if(!live)data=mockResponse(offlineNow);
 else data=await request(req,row,n);
 const call=data.output.find(o=>o.type==="function_call");
 const args=call?JSON.parse(call.arguments):{};
 if(args.now?.choice){
   const {choice,...common}=args.now;
   args.now={...choice,...common};
   call.arguments=JSON.stringify(args);
 }
 const now=args.now;
 chosen=now?.action;
 const variant=offered.find(v=>name(v)===chosen);
 if(!variant||Object.entries(variant.properties).some(([k,f])=>f.enum&&!f.enum.includes(now[k]))){
   if(travel&&names.includes("travel_to")&&args.next?.length===0)followUp=travel.compile(now,targets);
   if(followUp&&!allowTravel?.(followUp.tool))followUp=undefined;
   if(followUp){
     call.arguments=JSON.stringify({now:followUp.move,next:[]});
     row.insertions??=[];
     row.insertions.push({step:i,action:chosen,destination:followUp.destination});
   }else row.invalid=(row.invalid??0)+1;
 }
 return Response.json(data);
 }catch(e){failure=e;throw e}
 };
 const result=await tick({...env,DB},true,travel?{
   prepare:allowed=>{allowTravel=allowed;},followUp:()=>followUp,canContinue:tool=>queueTravel.canContinue(tool),
 }:undefined);
 if(failure)throw failure;
 const tool=decision?.tool??decision?.action??chosen??result.status;
 const arg=decision?.arguments;
 const step={tool,failed:!!decision?.failed||result.status!=="ok",queued:!!decision?.fromQueue};
 if(tool==="travel_to_object")step.target=arg?.objectId;
 if(tool==="travel_to")step.target=[arg?.x,arg?.y];
 row.steps.push(step);
 if(check){
   if(i===0){
     assert.equal(!!followUp,check.inserts);
     if(!check.inserts){assert.equal(row.invalid,1);break;}
     assert.equal(step.failed,false);
     assert.equal(db.prepare("SELECT count(*) AS n FROM events WHERE action='TRAVEL_FOR_ACTION'").get().n,1);
     assert.equal(db.prepare("SELECT json_array_length(state,'$.actionSequence.remaining') AS n FROM world").get().n,1);
   }else{
     if(check.interrupt){
       assert.notEqual(tool,check.choice.action);
       assert.equal(db.prepare("SELECT json_extract(state,'$.actionSequence') AS tail FROM world").get().tail,null);
     }else{
       assert.equal(tool,check.choice.action);
       assert.equal(step.failed,false);
     }
     break;
   }
 }
 if(!live)assert.ok(!step.failed,JSON.stringify({step,followUp,result,decision,row}));
 if(!step.failed&&["ask_oracle","write_code_draft"].includes(tool))break;
 if(!live&&i===1)throw Error("offline route failed");
 }
 print(live?"ROW":"DRY",JSON.stringify(row));
 }finally{db.close()}
}
async function verifyTravel(){
 const ask={action:"ask_oracle",question:"Why do leaves change colour?"};
 const harvest={action:"harvest_crop",plotId:"plot_001"};
 const pick={action:"pick_fruit",treeId:"tree_001"};
 const buy={action:"buy_item",itemId:"carrot_seeds"};
 const inspected="UPDATE vending_state SET inspected_at=CURRENT_TIMESTAMP";
 const ripe="UPDATE garden_plots SET planted_at=0,watered_at=0 WHERE id='plot_001'";
 const tree="UPDATE world_food_trees SET stock=1,last_seen_stock=1 WHERE id='tree_001'";
 const full="INSERT INTO world_food_inventory(fruit) VALUES "+Array(9).fill("('amber')").join(",");
 const busy="INSERT INTO oracle_queries(question) VALUES ('Already queued')";
 const cases=[
   ["funded purchase",buy,inspected,true],
   ["purchase without enough coins",buy,inspected+"; UPDATE vending_state SET coins=0",false],
   ["uninspected vending machine",buy,"",false],
   ["ready harvest",harvest,ripe,true],
   ["harvest with full bag",harvest,ripe+"; "+full,false],
   ["unripe harvest",harvest,"",false],
   ["known fruit",pick,tree,true],
   ["pick with full bag",pick,tree+"; "+full,false],
   ["busy Oracle",ask,busy,false],
   ["Oracle becomes busy",ask,"",true,busy],
   ["visitor arrives",ask,"",true,"INSERT INTO events(kind,content,action) VALUES('visitor','Hello Nimo','MESSAGE')"],
   ["hunger becomes critical",ask,"",true,"UPDATE world SET state=json_set(state,'$.emotions.hunger',1)"],
   ["bag fills before harvest",harvest,ripe,true,full],
 ];
 for(const [label,choice,setup,inserts,interruption] of cases){
   const {sqlite}=isolatedWorld();
   try{
     sqlite.exec("UPDATE world_position SET x=4,y=4; UPDATE vending_state SET coins=20; UPDATE world_settings SET hunger_rate=0; "+setup);
     await run(sqlite,0,2,"travel",false,{choice,inserts,
       ...(interruption?{interrupt:db=>db.exec(interruption)}:{})});
     print("CHECK",label);
   }finally{sqlite.close();}
 }
}

async function request(req,row,n){
 req.store=false;
 assert.equal(req.max_output_tokens,2200);
 const body=JSON.stringify(req);
 const reserve=Math.ceil(((Buffer.byteLength(body)+4096)*0.125+1100)*1.25);
 if(spent+reserve>(travelTrial?cap*10000:400000))throw Error("cap");
 spent+=reserve;
 const response=await send("https://api.openai.com/v1/responses",{method:"POST",headers:{Authorization:"Bearer "+process.env.OPENAI_API_KEY,"Content-Type":"application/json"},body,redirect:"error",signal:AbortSignal.timeout(90000)});
 if(!response.ok)throw Error("HTTP "+response.status);
 const data=await response.json();
 const {input_tokens:i,output_tokens:o,input_tokens_details:d}=data.usage;
 const c=d?.cached_tokens??0,w=d?.cache_write_tokens??0;
 assert.ok([i,o,c,w].every(x=>Number.isSafeInteger(x)&&x>=0)&&c+w<=i);
 const cost=Math.ceil(((i-c-w)*0.1+c*0.01+w*0.125+o*0.5)*1.25);
 spent+=cost-reserve;
 row.calls.push({i,o,c,w,cost,n,seq:++seq});
 assert.ok(i<=6000&&cost<=reserve);
 return data;
}
try{
 if(paid){
 assert.equal(process.env.GITHUB_REF,travelTrial?"refs/heads/experiment/stable-travel-269":"refs/heads/experiment/stable-tools-269");
 assert.equal(process.env.GITHUB_RUN_ATTEMPT,"1");
 assert.ok(process.env.OPENAI_API_KEY);
 }
 for(let round=0;round<(paid?(travelTrial&&cap<35?4:12):3);round++){
 for(let j=0;j<3;j++){
 const task=(round+j)%3;
 const {sqlite}=isolatedWorld();
 const [x,y]=[[4,4],[7,4],[9,5]][round%3];
 sqlite.prepare("UPDATE world_position SET x=?,y=?").run(x,y);
 sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.emotions.hunger',0.1)").run(goals[task]);
 sqlite.exec("UPDATE vending_state SET coins=20; UPDATE world_settings SET hunger_rate=0");
 for(let k=0;k<arms.length;k++)await run(sqlite,round,task,arms[(j+k+round*2)%arms.length],paid);
 sqlite.close();
 }
 }
 if(travelTrial&&!paid)await verifyTravel();
}catch(e){print("STOP",!paid||/^(HTTP |size |cap)/.test(e.message)?e.message.slice(0,100):e.name);process.exitCode=1}
finally{rmSync(dir,{force:true,recursive:true});print("TOTAL",spent,seq)}
