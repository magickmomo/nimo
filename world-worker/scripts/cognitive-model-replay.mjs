// Paired, single-turn screening on frozen private copies. No live writes,
// no actor model changes, no network calls unless a positive cap is specified.
import {readFileSync,writeFileSync} from "node:fs";
import {parseArgs} from "node:util";
import {createHash,randomInt} from "node:crypto";
import {pathToFileURL} from "node:url";
import {build} from "esbuild";
import {importSnapshot} from "./snapshot-experiment.mjs";
import {sqliteAdapter,loadWorldWorker} from "./isolated-world.mjs";
import {replay} from "./production-replay.mjs";
import {outputText,saveEncryptedReport} from "./cognitive-private-report.mjs";
import {validatePlan} from "./hourly-pursuit.mjs";

const {outputFiles}=await build({entryPoints:[new URL("../src/api-budget.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node"});
const {quote,emberCharge,cacheCharge,EMBER_MODEL}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const models=["gpt-6-luna",EMBER_MODEL];
const hash=value=>createHash("sha256").update(typeof value==="string"?value:JSON.stringify(value)).digest("hex");
const plannerStub={candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],selected:{type:"interest",goal:"Inspect an object",why:"Learn about the garden",successCriteria:["An inspection succeeds"],firstStep:"Travel to an object",completionProof:null}};
const memoryStub={choices:[{message:{content:JSON.stringify({reviewSummary:"Offline capture",memories:[]})}}]};
const config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
const docEnabled=!/^DOCUMENT_ACTIONS_ENABLED\s*=\s*"false"/m.test(config);
export const usageNumbers=data=>{
 const u=data?.usage, input=u?.input_tokens??u?.prompt_tokens,output=u?.output_tokens??u?.completion_tokens;
 if(![input,output].every(v=>Number.isSafeInteger(v)&&v>=0))throw Error("missing_usage");
 const details=u.input_tokens_details??u.prompt_tokens_details;
 const cached=details?.cached_tokens, reasoning=(u.output_tokens_details??u.completion_tokens_details)?.reasoning_tokens;
 return {input,output,cached:Number.isSafeInteger(cached)&&cached>=0&&cached<=input?cached:null,reasoning:Number.isSafeInteger(reasoning)&&reasoning>=0&&reasoning<=output?reasoning:null,details};
};
export function prepare(payload,kind,model,memoryOutputLimit=1800){
 if(![1800,4000].includes(memoryOutputLimit))throw Error("Invalid memory screen output limit");
 if(!models.includes(model)||payload.model!=="gpt-6-luna"||
   (kind==="planning"?(payload.reasoning?.effort!=="high"||payload.text?.format?.name!=="hourly_pursuit"):
   (kind!=="memory"||payload.reasoning_effort!=="high"||payload.response_format?.json_schema?.name!=="nimo_personal_memory_review")))throw Error("Unmatched request");
 if(kind==="memory"&&(payload.max_completion_tokens!==1800||payload.max_output_tokens!==undefined||payload.max_tokens!==undefined))throw Error("Unexpected memory request token limit");
 return {...payload,model,...(kind==="memory"?{max_completion_tokens:memoryOutputLimit}:{})};
}
export function reservation(payload,kind){
 const body=JSON.stringify(payload);
 // Validate the original bounded request through the production gate. Only the
 // isolated 4000-token screening path may add a separately reserved output allowance.
 const extended=kind==="memory"&&payload.max_completion_tokens===4000;
 const q=quote(extended?JSON.stringify({...payload,max_completion_tokens:1800}):body,kind==="memory"?"memory":"cognition",kind==="planning");
 // Luna may write a cache prefix. Reserve the highest documented write rate.
 return payload.model===EMBER_MODEL?q.reserve+(extended?emberCharge(0,2200):0):Math.ceil(((Buffer.byteLength(body)+4096)*0.25+
  (payload.max_output_tokens??payload.max_completion_tokens)*0.5)*1.25);
}
export function usageCharge(model,input,output,details){
 return model===EMBER_MODEL?emberCharge(input,output,details):cacheCharge(input,output,details,[0.1,0.5],0.01);
}
function planValidation(payload,data){
 if(data.status!=="completed")throw Error("incomplete_response");
 const content=data.output?.filter(x=>x.type==="message").flatMap(x=>x.content??[]).filter(x=>x.type==="output_text").map(x=>x.text).join("");
 const ctx=JSON.parse(payload.input.at(-1).content);
 const parsed=JSON.parse(content);
 const selected=validatePlan(parsed,docEnabled,ctx.utilities?.mode==="draft_only",!!ctx.websites,Number(ctx.websites?.browser?.remaining)>0,!!ctx.worldEditing);
 return {metrics:{valid:true,proposalCount:parsed.candidates.length,hasProof:!!selected.completionProof},blind:parsed};
}
async function memoryPreview(db,worker,hour,reply){
 const DB=sqliteAdapter(db),old=globalThis.fetch;let payload;
 try{
   globalThis.fetch=async(url,init)=>{
     if(String(url)!=="https://api.openai.com/v1/chat/completions"||payload)throw Error("Unexpected capture request");
     payload=JSON.parse(init.body);return Response.json(reply);
   };
   const result=await worker.consolidatePersonalExperiences({DB,OPENAI_API_KEY:"offline",MEMORY_MODEL:"gpt-6-luna",MEMORY_REASONING_EFFORT:"high",DOCUMENT_ACTIONS_ENABLED:docEnabled?"true":"false"},new Date(),hour);
   return {payload,result};
 }finally{globalThis.fetch=old;}
}
export async function captureCases(sql,capturedAt,{plannerCount=2,memoryCount=4}={}){
 if(!Number.isInteger(plannerCount)||plannerCount<0||plannerCount>2||!Number.isInteger(memoryCount)||memoryCount<1||memoryCount>8)throw Error("Invalid case limit");
 const cases=[];
 if(plannerCount)await replay({sql,capturedAt,decisions:plannerCount===1?2:34,arm:"hourly-pursuit",resumeAwake:true,resumeCopy:true,hourlyCadence:true,
  planRespond:payload=>{
   if(cases.length<plannerCount)cases.push({kind:"planning",payload,validate:data=>planValidation(payload,data)});
   return plannerStub;
  }});
 if(cases.length!==plannerCount)throw Error("Insufficient planner cases from copy");
 const worker=await loadWorldWorker(),db=importSnapshot(sql);
 try{
   // Exact same existing memory context for every arm; not a historical
   // reconstruction of what Nimo knew at that hour.
   const latest=new Date(capturedAt);latest.setUTCMinutes(0,0,0);
   const from=new Date(+latest-6*86400000).toISOString();
   const hours=db.prepare(`SELECT substr(created_at,1,13)||':00:00.000Z' AS hour,count(*) n
     FROM events WHERE created_at>=? AND created_at<? AND kind IN ('tool','thought')
       AND action NOT IN ('RETRIEVAL_OK','TRAVEL_START','ORACLE_ASK','ORACLE_ANSWER')
     GROUP BY hour HAVING n>=3 ORDER BY hour DESC LIMIT ?`).all(from,latest.toISOString(),memoryCount).reverse();
   for(const {hour} of hours){
     const {payload}=await memoryPreview(db,worker,hour,memoryStub);
     if(!payload)continue;
     cases.push({kind:"memory",payload,validate:async data=>{
       const fresh=importSnapshot(sql);
       try{
         if(data.choices?.[0]?.finish_reason&&data.choices[0].finish_reason!=="stop")throw Error("incomplete_response");
         const result=(await memoryPreview(fresh,worker,hour,data)).result;
         return {metrics:{valid:!result.validationError&&(result.excludedProposalCount??0)===0,
           proposalCount:result.proposals.length,rejected:result.excludedProposalCount??0,scanned:result.scanned},blind:{proposals:result.proposals,reviewSummary:result.reviewSummary}};
       }finally{fresh.close();}
     }});
   }
 }finally{db.close();}
 if(cases.filter(c=>c.kind==="memory").length!==memoryCount)throw Error("Insufficient memory cases from copy");
 return cases;
}
export async function runPairs(cases,{capPence=0,send,randomOrder=()=>randomInt(2),memoryOutputLimit=1800,onOutputs}={}){
 if(![1800,4000].includes(memoryOutputLimit))throw Error("Invalid memory screen output limit");
 if(!Number.isSafeInteger(capPence)||capPence<0||capPence>500)throw Error("Cap must be 0–500 integer pence");
 const each=Math.floor(capPence*10000/2), totals=Object.fromEntries(models.map(m=>[m,0])),rows=[],blind=[],key=[];
 let stop="complete";
 for(const [i,c] of cases.entries()){
   const requests=models.map(model=>({model,payload:prepare(c.payload,c.kind,model,memoryOutputLimit)})).map(x=>({...x,reserve:reservation(x.payload,c.kind)}));
   const matchedPayload={...requests[0].payload,model:"matched"};
   const row={case:i+1,kind:c.kind,requestHash:hash(matchedPayload),baselineRequestHash:hash({...c.payload,model:"matched"}),maxOutputTokens:matchedPayload.max_output_tokens??matchedPayload.max_completion_tokens,bytes:Buffer.byteLength(JSON.stringify(matchedPayload)),results:[]};
   rows.push(row);
   if(capPence===0){row.results=requests.map(x=>({model:x.model,reservedMicroGBP:x.reserve}));continue;}
   if(typeof send!=="function")throw Error("Positive cap needs an explicit inference transport");
   if(requests.some(x=>totals[x.model]+x.reserve>each)){stop="equal_cap";break;}
   // Reserve both arms before sending either and never reallocate unused funds.
   for(const x of requests)totals[x.model]+=x.reserve;
   const order=randomOrder()===1?[...requests].reverse():requests;
   const blinded={case:i+1,kind:c.kind,candidates:[]};
   blind.push(blinded);
   for(const x of order){
     const start=performance.now();let result={model:x.model,reservedMicroGBP:x.reserve};
     try{
       const data=await send(x.payload,c.kind);
       const label=blinded.candidates.length===0?"A":"B";
       const candidate={label,rawOutput:outputText(data,c.kind),status:"received"};
       blinded.candidates.push(candidate);
       key.push({case:i+1,label,model:x.model});
       onOutputs?.({blind,key});
       const elapsed=Math.round(performance.now()-start);
       const {input,output,cached,reasoning,details}=usageNumbers(data);
       const charge=usageCharge(x.model,input,output,details);
       const finish=data.choices?.[0]?.finish_reason;
       result={...result,input,output,cached,reasoning,chargedMicroGBP:charge,elapsedMs:elapsed,...(["stop","length","content_filter","tool_calls"].includes(finish)?{finishReason:finish}:{})};
       if(charge>x.reserve){totals[x.model]+=charge-x.reserve;result.status="overrun";row.results.push(result);stop="overrun";break;}
       totals[x.model]+=charge-x.reserve;
       try{
         const evaluated=await c.validate(data);
         result={...result,status:evaluated.metrics.valid?"valid":"rejected",...evaluated.metrics};
         candidate.validatedOutput=evaluated.blind;
       }catch{result.status="invalid_output";}
       candidate.status=result.status;
       onOutputs?.({blind,key});
       row.results.push(result);
     }catch(error){
       // Do not retry unknown provider charges. Reserved amount stays held.
       row.results.push({...result,status:"provider_or_usage_error",...(Number.isInteger(error?.httpStatus)?{httpStatus:error.httpStatus,providerCodes:error.providerCodes}:{}),elapsedMs:Math.round(performance.now()-start)});
       stop="provider_or_usage_error";break;
     }
   }

   if(stop!=="complete")break;
 }
 const matched=rows.filter(r=>r.results.length===2&&r.results.every(x=>["valid","rejected","invalid_output"].includes(x.status))).length;
 return {summary:{format:"nimo-cognitive-model-screen-v1",mode:capPence?"paid":"offline_quotes",capPence,perModelCapMicroGBP:each,memoryOutputLimit,totals,stop,matched,cases:rows},blind,key};
}
export function providerTransport({openaiKey,cloudflareKey,accountId,fetcher=fetch}){
 if(!openaiKey||!cloudflareKey||!/^[a-f0-9]{32}$/i.test(accountId??""))throw Error("Missing provider credentials");
 return async(payload,kind)=>{
   const ember=payload.model===EMBER_MODEL;
   const api=kind==="planning"?"responses":"chat/completions";
   const url=ember?`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/${api}`:`https://api.openai.com/v1/${api}`;
   const headers={Authorization:"Bearer "+(ember?cloudflareKey:openaiKey),"Content-Type":"application/json",
      ...(ember?{"cf-aig-collect-log":"false","cf-aig-collect-log-payload":"false","cf-aig-skip-cache":"true"}:{})};
   const response=await fetcher(url,{method:"POST",headers,redirect:"error",body:JSON.stringify(payload),signal:AbortSignal.timeout(kind==="planning"?60000:payload.max_completion_tokens===4000?90000:45000)});
   if(!response.ok){
     const body=await response.json().catch(()=>null);
     const codes=[body?.error?.code,...(Array.isArray(body?.errors)?body.errors.map(x=>x?.code):[])].filter(Number.isInteger);
     throw Object.assign(Error("Provider HTTP "+response.status),{httpStatus:response.status,providerCodes:codes});
   }
   return response.json();
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {values}=parseArgs({options:{snapshot:{type:"string"},at:{type:"string"},cap:{type:"string",default:"0"},"private-report":{type:"string"},"encrypted-report":{type:"string"},"memory-only-4000":{type:"boolean",default:false},"memory-output-4000":{type:"boolean",default:false}}});
 if(!values.snapshot||!values.at)throw Error("Expected --snapshot and --at");
 const cap=Number(values.cap);
 if(!Number.isSafeInteger(cap)||cap<0||cap>500)throw Error("Invalid cap");
 const sql=readFileSync(values.snapshot,"utf8");
 // Suppress raw local journal/validation diagnostics in public CI logs.
 const log=console.log.bind(console),warn=console.warn,error=console.error;
 console.log=console.warn=console.error=()=>{};
 try{
   const memoryOnly=values["memory-only-4000"];
   const cases=await captureCases(sql,values.at,{plannerCount:memoryOnly?0:2});
   if(cap&&values["encrypted-report"])saveEncryptedReport(values["encrypted-report"],{blind:[],key:[]});
   const result=await runPairs(cases,{capPence:cap,onOutputs:values["encrypted-report"]?report=>saveEncryptedReport(values["encrypted-report"],report):undefined,memoryOutputLimit:memoryOnly||values["memory-output-4000"]?4000:1800,send:cap?providerTransport({
     openaiKey:process.env.OPENAI_API_KEY,cloudflareKey:process.env.CLOUDFLARE_AI_API_TOKEN||process.env.CLOUDFLARE_API_TOKEN,accountId:process.env.CLOUDFLARE_ACCOUNT_ID}):undefined});
   if(values["private-report"]){
     if(process.env.GITHUB_ACTIONS)throw Error("Private reports cannot be written in public CI");
     writeFileSync(values["private-report"],JSON.stringify(result.blind,null,2),{mode:0o600,flag:"wx"});
     writeFileSync(values["private-report"]+".key",JSON.stringify(result.key,null,2),{mode:0o600,flag:"wx"});
   }
   log(JSON.stringify({...result.summary,snapshotHash:hash(sql),capturedAt:values.at},null,2));
 }catch{process.exitCode=1;log(JSON.stringify({status:"screen_failed",note:"No raw private data or provider error bodies exported."}));}
 finally{console.log=log;console.warn=warn;console.error=error;}
}
