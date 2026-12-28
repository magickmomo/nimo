import {parseArgs} from "node:util";
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {build} from "esbuild";
import {drawingFixture,capturedAt} from "./drawing-replay-fixture.mjs";
import {replay,allowance} from "./production-replay.mjs";
import {providerTransport,usageCharge} from "./cognitive-model-replay.mjs";
const luna="gpt-6-luna",ember="meta/muse-ember-1.1";
const {values}=parseArgs({options:{out:{type:"string"},cap:{type:"string",default:"0"},decisions:{type:"string",default:"12"}}});
const cap=Number(values.cap),decisions=Number(values.decisions);
if(!values.out||!Number.isInteger(cap)||cap<0||cap>12||cap%4||!Number.isInteger(decisions)||decisions<1||decisions>12)throw Error("Use an output directory, 0/4/8/12p cap and at most 12 decisions per arm");
mkdirSync(values.out,{recursive:true});
const {outputFiles}=await build({entryPoints:[new URL("../src/artwork-inspection.ts",import.meta.url).pathname],bundle:true,write:false,platform:"node",format:"esm"});
const {artworkPng}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const send=cap?providerTransport({openaiKey:process.env.OPENAI_API_KEY,cloudflareKey:process.env.CLOUDFLARE_AI_API_TOKEN||process.env.CLOUDFLARE_API_TOKEN,accountId:process.env.CLOUDFLARE_ACCOUNT_ID}):null;
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const report={mode:cap?"paid":"offline",capPence:cap,perArmPence:cap/4,decisions,feedback:"spatial",toolChoice:"auto",outputLimit:2200,pairs:[],arms:[]};
const outputs=[];
const save=()=>{writeFileSync(join(values.out,"report.json"),JSON.stringify(report,null,2));writeFileSync(join(values.out,"actual-outputs.json"),JSON.stringify(outputs,null,2));};
save();
for(const subject of ["pond","botanical"]){
 const sql=drawingFixture({fuller:true,subject});
 const order=subject==="pond"?[luna,ember]:[ember,luna];
 const pair={subject,labels:[],initialPromptMatched:null};report.pairs.push(pair);
 for(const [index,model] of order.entries()){
   const label=subject+"-"+(index?"B":"A");pair.labels.push({label,model});
   const charges=cap?allowance(cap/4):null;
   const calls=[];let initialPromptHash=null;
   const arm={label,model,subject,calls,microGBP:0};report.arms.push(arm);
   const actorTrial=async(original)=>{
     if(original.model!==luna||original.reasoning?.effort!=="low"||original.max_output_tokens!==2200||original.tools?.[0]?.name!=="decide_turn")throw Error("Unexpected actor schema/model");
     initialPromptHash??=hash(original);
     if(!cap){return {status:"completed",output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify({now:{choice:{action:"sketch",operation:"finish",target:1,status:"finished"},goal:null,intentDisposition:"keep"},next:[],doneWhen:null})}],usage:{input_tokens:0,output_tokens:0}};}
     const payload=structuredClone(original);payload.model=model;payload.reasoning={effort:model===ember?"high":"low"};
     // Ember only supports auto tool choice. Both arms use the same option.
     payload.tool_choice="auto";
     if(model===ember){
       // OpenAI cache directives are transport metadata, not drawing instructions.
       delete payload.prompt_cache_options;
       for(const message of payload.input??[])if(Array.isArray(message.content))for(const part of message.content)delete part.prompt_cache_breakpoint;
     }
     const bytes=Buffer.byteLength(JSON.stringify(payload));if(bytes>65536)throw Error("Invalid text request size");
     const reserve=model===ember?usageCharge(ember,bytes+4096,2200,undefined):Math.ceil(((bytes+4096)*0.25+2200*0.50)*1.25);
     if(!charges.reserve(reserve))throw Object.assign(Error("Arm cap reached"),{code:"cap"});
     const call={turn:calls.length+1,reservedMicroGBP:reserve,maxOutput:2200,reasoning:payload.reasoning.effort,requestHash:hash(payload)};calls.push(call);arm.microGBP=charges.total;save();
     const start=performance.now();
     let data;
     try{data=await send(payload,"planning");}catch(error){
       call.status="provider_error";call.httpStatus=error.httpStatus??null;call.providerCodes=error.providerCodes??[];save();throw error;
     }
     // Retain exact returned executable choices and final output text, not reasoning traces.
     outputs.push({label,turn:call.turn,model,status:data.status??null,incompleteReason:data.incomplete_details?.reason??null,
       output:(data.output??[]).filter(x=>x.type==="function_call"||x.type==="message")});
     const u=data.usage??{},input=u.input_tokens,output=u.output_tokens;
     if(!Number.isSafeInteger(input)||input<0||!Number.isSafeInteger(output)||output<0){
       call.status="missing_usage";save();throw Error("Provider usage missing; reservation held");
     }
     const charge=usageCharge(model,input,output,u.input_tokens_details);
     charges.settle(charge);Object.assign(call,{status:data.status??"returned",input,output,cached:u.input_tokens_details?.cached_tokens??0,
       reasoningTokens:u.output_tokens_details?.reasoning_tokens??null,chargedMicroGBP:charge,elapsedMs:Math.round(performance.now()-start)});
     arm.microGBP=charges.total;save();return data;
   };
   const art=async(_arm,page,initial)=>{const name=label+(initial?"":"-page-"+page.id)+".png";
     writeFileSync(join(values.out,name),await artworkPng(JSON.parse(page.strokes_json),page.paper_color));
     if(initial){arm.image=name;arm.finalPage={status:page.status,strokes:page.stroke_count,marks:JSON.parse(page.strokes_json)};}};
   const run=await replay({sql,capturedAt,decisions,arm:"drawing-spatial",actorTrial,artworkSink:art});
   Object.assign(arm,{snapshot:run.snapshot,settings:run.settings,initialPromptHash,stop:run.stop,decisions:run.decisions,rejected:run.rejected,drawing:run.drawing,actionCounts:run.counts,steps:run.steps,requestResults:run.requests.map(r=>({status:r.status,rejection:r.rejection??null}))});
   arm.microGBP=charges?.total??0;save();
 }
 const a=report.arms.filter(x=>x.subject===subject);
 pair.initialPromptMatched=a[0].initialPromptHash===a[1].initialPromptHash&&a[0].snapshot===a[1].snapshot&&a[0].settings===a[1].settings;
 if(!pair.initialPromptMatched)throw Error("Initial condition mismatch");
}
report.totalMicroGBP=report.arms.reduce((n,a)=>n+a.microGBP,0);
report.comparable=report.pairs.every(p=>p.initialPromptMatched)&&report.arms.every(a=>a.stop==="complete"&&a.decisions===decisions);
save();
console.log(JSON.stringify({mode:report.mode,capPence:cap,comparable:report.comparable,totalMicroGBP:report.totalMicroGBP,arms:report.arms.map(a=>({label:a.label,model:a.model,stop:a.stop,decisions:a.decisions,rejected:a.rejected,drawing:a.drawing,microGBP:a.microGBP}))}));
