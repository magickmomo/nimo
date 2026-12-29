// Isolated engineering A/B arm. Main and candidate use the same harness,
// capture, virtual clock and production planner/actor budgets.
import {readFileSync} from "node:fs";
import {parseArgs} from "node:util";
import {replay} from "./production-replay.mjs";
import {providerTransport} from "./cognitive-model-replay.mjs";

const {values}=parseArgs({options:{snapshot:{type:"string"},at:{type:"string"},cap:{type:"string",default:"0"},candidate:{type:"boolean"},seconds:{type:"string",default:"10800"}}});
const cap=Number(values.cap),seconds=Number(values.seconds);
if(!values.snapshot||!values.at||!Number.isInteger(cap)||cap<0||cap>50||!Number.isInteger(seconds)||seconds<120||seconds>10800||cap&&seconds!==10800)throw Error("Invalid engineering replay parameters");
const log=console.log.bind(console);
const stub={status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],selected:{type:"interest",goal:"Inspect an object",why:"Learn about the garden",successCriteria:["An inspection succeeds"],firstStep:"Travel to an object",completionProof:null}})}]}],usage:{input_tokens:0,output_tokens:0}};
try{
 const transport=cap?providerTransport({openaiKey:process.env.OPENAI_API_KEY,cloudflareKey:process.env.CLOUDFLARE_AI_API_TOKEN,accountId:process.env.CLOUDFLARE_ACCOUNT_ID}):null;
 const result=await replay({sql:readFileSync(values.snapshot,"utf8"),capturedAt:values.at,decisions:90,
  resumeAwake:true,resumeCopy:true,hourlyCadence:true,paidCapPence:cap||undefined,
  engineeringTrial:{candidate:!!values.candidate,seconds,planner:payload=>transport?transport(payload,"planning"):stub}});
 log(JSON.stringify({format:"nimo-engineering-replay-v1",candidate:!!values.candidate,capPence:cap,...result},null,2));
}catch{process.exitCode=1;log(JSON.stringify({status:"engineering_replay_failed"}));}
