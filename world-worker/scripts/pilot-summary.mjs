// Pipe Worker log lines or Wrangler JSONL into this script, one observation per line.
// Use a complete time window including failed calls and the queued steps they generated.
import {createInterface} from "node:readline";
import {pathToFileURL} from "node:url";

export function summarizePilot(events){
  const calls=new Map();
  const reservations=new Set();
  const actions={};
  let accepted=0,inserted=0,rejected=0,failed=0;
  for(const [name,data] of events){
    if(name==="NIMO_PILOT_RESERVATION")reservations.add(data.id);
    if(name==="NIMO_PILOT_CHARGE")calls.set(data.id,data);
    if(name==="NIMO_PILOT_REJECTION")rejected++;
    if(name==="NIMO_PILOT_STEP"){
      if(!data.accepted){failed++;continue;}
      accepted++;
      if(data.insertedTravel)inserted++;
      actions[data.action]=(actions[data.action]??0)+1;
    }
  }
  const charges=[...calls.values()];
  const sum=key=>charges.reduce((value,entry)=>value+entry[key],0);
  const unresolved=[...reservations].filter(id=>!calls.has(id)).length;
  const pence=sum("chargedMicropounds")/10000;
  const total=calls.size+unresolved;
  const costPer=count=>!unresolved&&calls.size&&count?pence/count:null;
  const ratio=(a,b)=>b?a/b:null;
  return {
    calls:total,accepted,inserted,rejected,failed,actions,
    unresolved,overruns:charges.filter(c=>c.status!=="settled").length,
    cacheHitFraction:ratio(charges.filter(c=>c.cached>0).length,calls.size),
    cachedInputFraction:ratio(sum("cached"),sum("input")),
    rejectionRate:ratio(rejected,total),drawingShare:ratio(actions.draw_strokes??0,accepted),
    pence,pencePerDecision:costPer(total),pencePerAcceptedStep:costPer(accepted),
    penceExcludingInsertedSteps:costPer(accepted-inserted),
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const events=[];
  for await(const line of createInterface({input:process.stdin})){
    const messages=line.trimStart().startsWith("{")
      ?(JSON.parse(line).logs??[]).map(log=>log.message.join(" ")):[line];
    for(const message of messages){
      const match=message.match(/(NIMO_PILOT_(?:STEP|REJECTION|CHARGE|RESERVATION)) (\{.*\})/);
      if(match)events.push([match[1],JSON.parse(match[2])]);
    }
  }
  console.log(JSON.stringify(summarizePilot(events),null,2));
}
