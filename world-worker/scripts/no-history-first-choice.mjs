import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
function variant(req, mode) {
 if(mode==="baseline") return req;
 const out=JSON.parse(JSON.stringify(req));
 const msg=out.input.at(-1), c=JSON.parse(msg.content);
 for(const k of ["recentExperiences","intentionProgress","recentMemories","oracleHistory","latestThinking","lastGoalResult","pendingIntent","repetition","plan","planContext","citableEvidence"]) delete c[k];
 if(c.navigation) delete c.navigation.recentFailures;
 if(c.sketchbook) delete c.sketchbook.recent;
 if(c.observedActionHistory){c.learnedEffects=c.observedActionHistory.filter(x=>typeof x==="string"&&/^eat_fruit\([a-z]+\): fullness [+-]?\d+(\.\d+)? \(n=\d+\)$/.test(x));delete c.observedActionHistory;}
 if(c.projects) c.projects=c.projects.map(({id,title,status})=>({id,title,status}));
 // Keep saved artifacts as current-world objects, not a sequence of actions.
 if(mode==="no-goal"){delete c.currentIntention;delete c.goalLimit;}
 msg.content=JSON.stringify(c);
 const d=out.input.at(-2);
 d.content=d.content.split("\n").filter(s=>!(/intentionProgress|citableEvidence/i.test(s)||(mode==="no-goal"&&/doneWhen|goalAssessment|update_intention/i.test(s)))).join("\n");
 d.content+="\nChoose your next action using the current world, available actions and any verified learned effects. There is no action history in this request. "+(mode==="no-goal"?"Choose only the next action, not a goal. Do not create, update or close an intention. If the schema requires goal fields, return null.":"If there is an active goal, use it as direction. If there is none, you may choose one under the normal goal rules.");
 return out;
}
const frozen=JSON.parse(readFileSync(process.argv[2],'utf8'));
const paid=process.argv[3]==='--paid';
const cap=100000;
const order=['baseline','goal','no-goal'];
const scenes=['rest','stale','hungry'];
const noHistory=['recentExperiences','intentionProgress','recentMemories','oracleHistory','latestThinking','lastGoalResult','pendingIntent','citableEvidence','observedActionHistory'];
let spent=0,held=0,count=0,stop=null;
const micros=(i,o,rate)=>Math.ceil((i*rate+o*.5)*1.25);
const actionName=x=>typeof x==='string'&&/^[a-z_]{1,48}$/.test(x)?x:null;
const requests={};
for(const scene of scenes) {
  const original=frozen[scene];const curr=JSON.parse(original.input.at(-1).content);
  assert.equal(original.model,'gpt-6-luna');assert.ok(curr.currentIntention);
  assert.ok(typeof curr.needsPercent?.fullness==='number');
  if(scene==='rest') assert.equal(curr.recentExperiences?.[0]?.action,'RESTED');
  if(scene==='stale') assert.ok(curr.needsPercent.fullness>40&&!curr.food.inventory.some(i=>i.fruit==='amber'));
  if(scene==='hungry') assert.ok(curr.needsPercent.fullness<=15&&curr.food.inventory.some(i=>i.fruit==='amber'));
  requests[scene]={};
  for(const mode of order) {
    const req=variant(original,mode),c=JSON.parse(req.input.at(-1).content);
    assert.deepEqual(req.tools,original.tools);
    assert.deepEqual(req.input[0],original.input[0]);
    for(const key of ['availability','needsPercent','food','garden','perception']) assert.deepEqual(c[key],curr[key]);
    if(mode!=='baseline') assert.ok(noHistory.every(k=>!(k in c)));
    if(mode==='no-goal') assert.ok(!('currentIntention' in c)&&!('goalLimit' in c));
    else assert.equal(c.currentIntention,curr.currentIntention);
    const body=JSON.stringify(req);
    assert.ok(Buffer.byteLength(body)<65536&&req.max_output_tokens===2200&&req.tools.every(t=>t.type==='function'));
    requests[scene][mode]={body,req,c};
  }
}
if(!paid){console.log('27 scheduled requests; paired inputs and schemas verified; no calls made');process.exit(0);}
assert.ok(process.env.OPENAI_API_KEY);
trial: for(let repeat=0;repeat<3;repeat++) for(let s=0;s<3;s++) for(let i=0;i<3;i++){
  const scene=scenes[(s+repeat)%3], mode=order[(i+repeat+s)%3];
  const {body,c,req}=requests[scene][mode];const reserve=micros(Buffer.byteLength(body)+4096,req.max_output_tokens,.25);
  if(spent+reserve>cap){stop='cap';break trial;}
  held=reserve;
  count++;
  let data;
  try{
    const res=await fetch('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.OPENAI_API_KEY},body});
    if(!res.ok){stop='provider_'+res.status;break trial;}
    data=await res.json();
  }catch{stop='unsettled_transport';break trial;}
  const u=data.usage,d=u?.input_tokens_details??{};
  if(!Number.isSafeInteger(u?.input_tokens)||u.input_tokens<0||!Number.isSafeInteger(u?.output_tokens)||u.output_tokens<0){stop='unsettled_usage';break trial;}
  const writes=d.cache_write_tokens??0,long=d.cache_write_tokens_details?.ttl_12h_tokens??0,short=d.cache_write_tokens_details?.ttl_30m_tokens??writes;
  const cacheOK=[writes,long,short].every(n=>Number.isSafeInteger(n)&&n>=0)&&short+long===writes&&writes<=u.input_tokens;
  const reads=Number.isSafeInteger(d.cached_tokens)&&d.cached_tokens>=0&&d.cached_tokens<=u.input_tokens-writes?d.cached_tokens:0;
  const charge=cacheOK?Math.ceil(1.25*((u.input_tokens-writes-reads)*.10+reads*.01+short*.125+long*.25+u.output_tokens*.5)):micros(u.input_tokens,u.output_tokens,.25);
  spent+=charge;
  if(charge>held){stop='overrun';held=0;break trial;}
  held=0;
  let args,now,choice;
  try{const call=data.output?.find(x=>x.type==='function_call'&&x.name==='decide_turn');args=JSON.parse(call.arguments);now=args.now;choice=now?.choice; } catch {}
  const action=actionName(choice?.action??now?.action);
  const proposed=typeof now?.goal==='string'&&now.goal.trim().length>0;
  const edit=now?.intentDisposition;
  console.log('NIMO_CHOICE '+JSON.stringify({scene,mode,sample:repeat+1,action,proposedGoal:proposed,hasFinishLine:!!args?.doneWhen?.outcomes?.length,noGoalViolation:mode==='no-goal'&&(proposed||action==='update_intention'||!!args?.doneWhen||edit==='complete'||edit==='abandon'),
    usefulHunger:scene==='hungry'&&action==='eat_fruit'&&(choice?.fruit??now?.fruit)==='amber',viable:!!action&&c.availability.availableHere.includes(action),charge}));
}
console.log('NIMO_TOTAL '+JSON.stringify({sent:count,spent,held,cap,stop}));
if(stop||count!==27)process.exitCode=1;
