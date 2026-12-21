// Isolated matched replay. Never writes to the production world.
import {readFileSync} from "node:fs";
import {importSnapshot} from "./snapshot-experiment.mjs";
import {replay} from "./production-replay.mjs";

const [snapshot,at]=process.argv.slice(2);
if(!snapshot||!at)throw Error("Snapshot and UTC capture time required");
const sql=readFileSync(snapshot,"utf8"),db=importSnapshot(sql);
const facts=db.prepare("SELECT fruit, count, informative, mean FROM world_food_memory ORDER BY fruit").all()
  .filter(r=>["amber","blue","red"].includes(r.fruit)&&r.informative>0&&Number.isFinite(r.mean))
  .map(r=>({fruit:r.fruit,measuredFullnessChange:-r.mean,samples:r.informative}));
db.close();
if(!facts.some(f=>f.fruit==="blue")||!facts.some(f=>f.fruit==="amber"))throw Error("Missing measured food facts");
const transport=globalThis.fetch,results=[];
for(const arm of ["A","B","C"]){
  const calls=[];
  globalThis.fetch=async(url,init)=>{
    if(String(url)!=="https://api.openai.com/v1/responses")throw Error("Unexpected endpoint");
    const p=JSON.parse(init.body);
    if(p.tools?.[0]?.name!=="decide_turn")throw Error("Unexpected tool");
    let context;
    if(Array.isArray(p.input)){
      const m=p.input.findLast(m=>m.role==="user");
      context=JSON.parse(m.content);
      if(arm!=="A"){context.food={...context.food,measuredFullnessEffects:facts};m.content=JSON.stringify(context);}
    }else{
      const split=p.input.indexOf("\n\n{");
      if(split<0)throw Error("Unrecognised prompt");
      context=JSON.parse(p.input.slice(split+2));
      if(arm!=="A"){context.food={...context.food,measuredFullnessEffects:facts};
        p.input=p.input.slice(0,split+2)+JSON.stringify(context);}
    }
    if(arm==="C")p.reasoning={effort:"high"};
    const body=JSON.stringify(p);
    const response=await transport(url,{...init,body});
    const data=await response.clone().json().catch(()=>null);
    const call={fullness:context.needsPercent?.fullness,hasInjectedFacts:arm!=="A",
      inventory:(context.food?.inventory??[]).map(i=>i.fruit??i.kind).filter(i=>["amber","blue","red","carrot","tomato","crop"].includes(i)),
      knownTrees:(context.food?.trees??[]).filter(t=>["amber","blue","red"].includes(t.seen_fruit))
        .map(t=>({id:t.id,fruit:t.seen_fruit,stock:t.last_seen_stock})),
      effort:p.reasoning.effort,http:response.status,status:data?.status??null,
      input:data?.usage?.input_tokens??null,output:data?.usage?.output_tokens??null,
      reasoning:data?.usage?.output_tokens_details?.reasoning_tokens??null};
    const tool=data?.output?.find(o=>o.type==="function_call");
    if(tool){try{const now=JSON.parse(tool.arguments)?.now;
      const a=now?.choice??now;
      if(a){call.action=a.action; if(["amber","blue","red"].includes(a.item))call.item=a.item;}
    }catch{}}
    calls.push(call);
    return response;
  };
  try{
    const r=await replay({sql,capturedAt:at,decisions:8,paidCapPence:5,resumeAwake:true,resumeCopy:true});
    results.push({arm,snapshot:r.snapshot,settings:r.settings,stop:r.stop,decisions:r.decisions,
      rejected:r.rejected,initialGoal:r.initialGoal,initialQueue:r.initialQueue,
      initiallyEnabled:r.initiallyEnabled,initialJourney:r.initialJourney,
      microGBP:r.microGBP,counts:r.counts,repeated:r.repeated,
      steps:r.steps.map(s=>({action:s.action,accepted:s.accepted,fullness:s.fullness})),calls});
  }finally{globalThis.fetch=transport;}
  if(runsExceeded(results))break;
}
function runsExceeded(rs){return rs.some(r=>r.stop!=="complete");}
process.stdout.write(JSON.stringify({capturedAt:at,facts,capPence:15,results,
  comparable:results.length===3&&results.every(r=>r.stop==="complete"&&r.decisions===8&&r.snapshot===results[0].snapshot)},null,2)+"\n");
