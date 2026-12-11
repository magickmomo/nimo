import {readFileSync,writeFileSync} from "node:fs";
import {replayAffect} from "../src/affect/replay.ts";
import {dimensions} from "../src/affect/dynamic-appraisal.ts";
const [input,output]=process.argv.slice(2);
const raw=JSON.parse(readFileSync(input,"utf8"));
const data=Array.isArray(raw)?raw[0]?.results:raw.results;
if(!Array.isArray(data)||!data.length||data.length>100)throw Error("Expected 1–100 historical events");
const events=data.map(x=>{
 const o=x.outcome_json?JSON.parse(x.outcome_json):{};
 const c=x.context_json?JSON.parse(x.context_json):{};
 const status=x.action==="ERROR"||/Object journey did not complete/.test(x.content)?"infrastructure_error":x.action==="ORACLE_ASK"?"pending":"observed";
 return {id:String(x.id),at:Date.parse(x.created_at),action:x.action,outcome:x.content,intention:c.intention,status,baseline:{action:c.action??x.action,failed:status==="infrastructure_error"||o.failed===true,pending:status==="pending",effect:o.effect,novelty:"none",newPlace:false,oracleAnswered:x.action==="ORACLE_ANSWER"}};
});
if(!process.env.OPENAI_API_KEY)throw Error("Missing existing OpenAI key");
const obj=properties=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
const schema=obj({scores:obj(Object.fromEntries(dimensions.map(d=>[d,{type:["number","null"]}]))),evidence:obj(Object.fromEntries(dimensions.map(d=>[d,{type:"array",items:{type:"string"}}]))),explanation:obj(Object.fromEntries(dimensions.map(d=>[d,{type:"string"}])))});
let calls=0;const usage=[];
const provider={model:"gpt-6-luna",async complete(system,input){
 if(++calls>100)throw Error("Call cap exceeded");
 const body=JSON.stringify({model:"gpt-6-luna",reasoning_effort:"none",max_completion_tokens:1400,messages:[{role:"system",content:system},{role:"user",content:input}],response_format:{type:"json_schema",json_schema:{name:"affect_appraisal",strict:true,schema}}});
 // Text byte count plus provider framing allowance; conservative reservation in USD.
 const reserve=((new TextEncoder().encode(body).length+4096)*.1+1400*.5)/1e6;
 if(reserve>0.005)throw Error("Per-call reservation too large");
 const res=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+process.env.OPENAI_API_KEY,"Content-Type":"application/json"},body,signal:AbortSignal.timeout(45000)});
 if(!res.ok)throw Error("OpenAI HTTP "+res.status+"; no retry");
 const response=await res.json();usage.push(response.usage);
 if(response.choices?.[0]?.finish_reason!=="stop"||!response.choices?.[0]?.message?.content)throw Error("Incomplete appraisal");
 return JSON.parse(response.choices[0].message.content);
}};
const rows=await replayAffect(events,provider);
const totals=usage.reduce((a,u)=>({input:a.input+(u?.prompt_tokens??0),output:a.output+(u?.completion_tokens??0)}),{input:0,output:0});
const count=values=>Object.fromEntries([...new Set(values)].map(v=>[v,values.filter(x=>x===v).length]));
const dimensionCoverage=Object.fromEntries(dimensions.map(d=>[d,{known:rows.filter(r=>typeof r.appraisal?.scores[d]==="number").length,rejected:rows.filter(r=>r.appraisal?.rejections?.[d]).length}]));
const summary={calls,totals,estimatedUsd:(totals.input*.1+totals.output*.5)/1e6,statuses:count(events.map(e=>e.status)),categories:count(events.map(e=>e.action)),baselineCoverage:rows.filter(r=>r.baseline).length,dynamicCoverage:rows.filter(r=>r.applied).length,dimensionCoverage,rows:rows.map((r,i)=>({...r,observed:events[i].outcome,status:events[i].status,intention:events[i].intention}))};
writeFileSync(output,JSON.stringify(summary,null,2));
console.log("BROAD_SUMMARY="+JSON.stringify({...summary,rows:undefined}));
for(const r of summary.rows)console.log("BROAD_ROW="+JSON.stringify(r));
