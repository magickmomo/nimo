import {createRequire} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const [root,input,mode]=process.argv.slice(2);
assert(['smoke','rehearse','approved-20-usd-0.10'].includes(mode));
const paid=mode.startsWith('approved'), limit=10;
if(paid)assert(process.env.GITHUB_ACTIONS==='true' && process.env.GITHUB_RUN_ATTEMPT==='1' && process.env.OPENAI_API_KEY);
const seed=JSON.parse(fs.readFileSync(input));
assert(seed.at==='2026-12-11T13:25:15.633Z' && seed.model==='gpt-6-luna' && seed.goal);
assert.deepEqual(seed.history.map(e=>e.id),[16953,16952,16951,16949]);
const {isolatedWorld,loadWorldWorker}=await import(pathToFileURL(resolve(root,'world-worker/scripts/isolated-world.mjs')));
const require=createRequire(resolve(root,'world-worker/package.json'));
const built=await require('esbuild').build({entryPoints:[resolve(root,'world-worker/src/memory/validate-memory-proposals.ts')],bundle:true,write:false,format:'esm',platform:'node'});
const {eligibleEvent}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
function select(history,ledger,lastIds,goal,attempts){
 const last=history.filter(e=>lastIds.has(e.id));
 if(!last.length && history.length)last.push(history[0]);
 const verified=ledger.filter(e=>eligibleEvent(e) && (e.action!=='TRAVEL_OK'||/arrived at/i.test(e.content)));
 const ids=new Set(goal?attempts.filter(a=>a.forCurrentIntention && ['observed','unchanged','failed'].includes(a.status)).map(a=>a.eventId):[]);
 const evidence=verified.find(e=>ids.has(e.id))??verified[0];
 if(evidence && !last.some(e=>e.id===evidence.id))last.push(history.find(e=>e.id===evidence.id)??evidence);
 return last;
}
const fake=(id,action)=>({id,action,kind:action==='WRITE_JOURNAL'?'thought':'tool',content:'recorded result'});
const h=[fake(6,'WRITE_JOURNAL'),fake(5,'INSPECT_OK'),fake(4,'TRAVEL_ERROR')], latest=new Set([6]);
const choose=(g,a)=>select(h,h,latest,g,a).map(e=>e.id);
assert.deepEqual(choose(null,[]),[6,5]);
assert.deepEqual(choose('goal',[{eventId:4,forCurrentIntention:false,status:'observed'}]),[6,5]);
assert.deepEqual(choose('goal',[{eventId:4,forCurrentIntention:true,status:'failed'}]),[6,4]);
assert.deepEqual(select(h,h,new Set([6,5]),null,[]).map(e=>e.id),[6,5]);
assert.deepEqual(select(h.slice(0,1),[],latest,null,[]).map(e=>e.id),[6]);
const {tick,advanceJourney}=await loadWorldWorker();
const output=console.log.bind(console), realFetch=globalThis.fetch, RealDate=Date;
console.log=console.warn=console.error=()=>{};
let now=Date.parse(seed.at),arm,ord,requestCount=0,spent=0,stop=false;
globalThis.Date=class extends RealDate {
  constructor(...a){super(...(a.length?a:[now]));}
  static now(){return now;}
};
const snapshots=new Map(), reports={four:[],one:[]}, worlds={};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const worldState=s=>JSON.parse(s.prepare('SELECT state FROM world WHERE id=1').get().state);
const point=s=>s.prepare('SELECT x,y FROM world_position WHERE id=1').get();
const marker=s=>s.prepare('SELECT max(id) id FROM events').get().id;
const originalFlags={COMPACT_CONTEXT:'true',INTENTION_PROGRESS:'true',STRUCTURED_THINKING:'true',REFLECTION_COMMITMENTS:'true',REFLECTION_FOLLOW_THROUGH:'true',ACTION_SEQUENCES:'true',FAST_ACTION_QUEUE:'true',SOCIAL_DRAFTS_ENABLED:'true',DISCOVERY_MARKER_ENABLED:'true'};
function clone(){
 const {sqlite:s,DB}=isolatedWorld(), run=(q,...p)=>s.prepare(q).run(...p);
 s.function('strftime',(fmt,arg)=>{assert(arg==='now' && fmt==='%Y-%m-%dT%H:%M:%fZ');return new Date().toISOString()});
 run("update world set state=json_set(state,'$.emotions.hunger',?,'$.emotions.curiosity',?,'$.currentGoal',null,'$.lastTick',?)",1-seed.needs.fullness/100,seed.needs.curiosity/100,seed.at);
 run('update world_position set x=?,y=?',seed.position.x-1,seed.position.y-1);
 run('update world_settings set hunger_rate=?',seed.rate);
 const progress={since:seed.progress.since,lastTransition:seed.progress.lastTransition,attempts:seed.progress.attempts.map(({forCurrentIntention,...a})=>({...a,intentionSince:forCurrentIntention?seed.progress.since:null}))};
 run("update world set state=json_set(state,'$.currentGoal',?,'$.tickCount',?,'$.intentionProgress',json(?))",seed.goal,Math.max(seed.progress.since,...progress.attempts.map(a=>a.tick)),JSON.stringify(progress));
 for(const e of seed.history)run('insert into events(id,created_at,kind,action,content) values(?,?,?,?,?)',e.id,e.when,e.kind,e.action,e.content);
 const {id,...thought}=seed.think;run('insert into structured_thoughts values(?,?,?)',id,18609,JSON.stringify(thought));
 for(const p of seed.projects)run('insert into nimo_projects values(?,?,?,?,?,?,?,?,?)',p.id,p.title,p.objective,p.next_step,p.progress_note,p.status,p.created_at,p.updated_at,p.completed_at);
 for(const m of seed.memories)run('insert into consolidated_memories_v2(id,subject,statement,category,confidence,status,memory_kind) values(?,?,?,?,?,?,?)',m.id,m.subject,m.statement,m.category,m.confidence,m.status,m.kind);
 for(const t of seed.food.trees)run('update world_food_trees set stock=?,seen_fruit=?,last_seen_stock=?,last_inspected_at=? where id=?',t.last_seen_stock,t.seen_fruit,t.last_seen_stock,seed.at,t.id);
 for(const g of seed.garden.inventory)run('insert or replace into garden_inventory(id,kind,water_units) values(?,?,?)',g.id,g.kind,g.water_units);
 run("insert into nimo_sketchbook values(1,?,'fixture')",seed.at);
 run('update vending_state set coins=?,inspected_at=?',seed.vending.coins,seed.at);
 run("insert into discovery_marker values(1,'fixture',2,12,'Reconstructed pending marker',?,null)",seed.at);
 const flowers=Math.max(1,seed.garden.inventoryUsed-seed.garden.inventory.length-seed.food.inventory.length);
 for(let i=0;i<flowers;i++)run("insert into wildflower_inventory(kind) values('wildflower')");
 // Known destinations span the whole map in the archived tool. Prior visit counts are unavailable.
 for(let x=0;x<16;x++)for(let y=0;y<16;y++)run('insert or ignore into world_seen(x,y) values(?,?)',x,y);
 return {s,DB,env:{...originalFlags,DB,OPENAI_MODEL:seed.model,OPENAI_API_KEY:'offline-transport'},lastDest:null,lastJournal:null,sinceArrival:true,lastIds:new Set([16953,16952])};
}
for(const a of ['four','one'])worlds[a]=clone();
const price=(i,o)=>Math.ceil(1.25*(i*.1+o*.5));
let row,previousInput;
globalThis.fetch=async(url,init)=>{
 assert.equal(String(url),'https://api.openai.com/v1/responses');
 const r=JSON.parse(init.body);
 assert(r.model===seed.model && r.max_output_tokens<=2200 && r.tools.every(t=>t.type==='function') && typeof r.input==='string');
 assert(!row.called && requestCount<2*limit && !stop);
 const lines=r.input.split('\n'),n=lines.findIndex(s=>s.startsWith('{')&&s.includes('"recentExperiences"')),c=JSON.parse(lines[n]);
 if(ord===1||!paid){
   const normalized=hash({...r,input:lines.map((l,i)=>i===n?JSON.stringify({...c,recentExperiences:[]}):l).join('\n')});
   if(!snapshots.has(ord))snapshots.set(ord,normalized);else assert.equal(normalized,snapshots.get(ord),'Arm input drift with identical scripted decisions');
 }
 if(ord===1){
  assert.deepEqual(c.recentExperiences.map(e=>e.id),seed.history.map(e=>e.id));
  assert.deepEqual(c.needsPercent,seed.needs);assert.deepEqual(c.perception.position,seed.position);
  assert.equal(c.currentIntention,seed.goal);assert(r.tools.some(t=>t.name==='rest'));
  assert.equal(c.projects.length,2);assert.equal(c.recentMemories.length,3);
 }
 row.guardThink=r.tools.some(t=>t.name==='think');
 if(arm==='one'){const w=worlds[arm],ledger=w.s.prepare('select id,created_at as "when",kind,action,substr(content,1,500) as content from events order by id desc limit 160').all();
 c.recentExperiences=select(c.recentExperiences,ledger,w.lastIds,c.currentIntention,c.intentionProgress?.attempts??[]);lines[n]=JSON.stringify(c);r.input=lines.join('\n')}
 row.history=c.recentExperiences.length;row.called=true;row.maxInputBytes=Buffer.byteLength(JSON.stringify(r));
 const body=JSON.stringify(r),reserve=price(Buffer.byteLength(body)+4096,r.max_output_tokens);
 if(paid && spent+reserve>100000){stop=true;throw Error('Cap');}
 requestCount++;
 if(paid){
  spent+=reserve;stop=true;
  const response=await realFetch(url,{method:'POST',headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},body,redirect:'error',signal:AbortSignal.timeout(60000)});
  if(!response.ok){stop=true;throw Error('Provider failure');}
  const data=await response.clone().json(),u=data.usage;
  if(!u||![u.input_tokens,u.output_tokens].every(x=>Number.isSafeInteger(x)&&x>=0)){stop=true;throw Error('Usage missing')}
  const charge=price(u.input_tokens,u.output_tokens);assert(charge<=reserve);
  spent+=charge-reserve;Object.assign(row,{input:u.input_tokens,output:u.output_tokens,costMicros:charge});
  stop=false;return response;
 }
 const inspect=r.tools.find(t=>t.name==='inspect');
 let name='write_journal',args={text:'A quiet garden pause.',goal:null,intentDisposition:'keep'};
 if(ord===1){name='rest';args={goal:null,intentDisposition:'keep'}}
 if(ord===3){name='plan_actions';args={first:'travel_to_object:tree_004',next:[{action:'pick_fruit',target:'tree_004',seed:null},{action:'eat_fruit',target:'amber',seed:null}]}}
 if(ord===2){name='inspect';args={direction:inspect.parameters.properties.direction.enum[0],goal:null,intentDisposition:'keep'}}
 return Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
};
function tokens(s){return new Set((s||'').toLowerCase().match(/[a-z]{3,}/g)||[])}
function similar(a,b){const x=tokens(a),y=tokens(b);return [...x].filter(t=>y.has(t)).length/Math.max(1,new Set([...x,...y]).size)>=0.45}
async function turn(label){
 arm=label;const w=worlds[arm],other=worlds[arm==='four'?'one':'four'];
 const peer=hash([marker(other.s),point(other.s),worldState(other.s)]);
 const before=marker(w.s),old=worldState(w.s),start=point(w.s);
 row={turn:ord,called:false};let ticks=0;
 do{if(++ticks>12)throw Error('Queue failed to drain');const res=await tick(w.env,true);
 if(res.status==='model_error'||stop){row.failed=true;break}
 if(!['ok','action_in_progress'].includes(res.status))throw Error('Unexpected tick '+res.status);
 }while(!row.called);
 await advanceJourney(w.DB,new Date(),true);
 // Drain queued actions on their fast deadlines before advancing the three-minute decision clock.
 // Normal scheduling enforces modelNotBefore if a plan is invalidated.
 const decisionNow=now, countBefore=requestCount;
 for(let j=0;worldState(w.s).actionSequence && j<3;j++){
   const deadline=Date.parse(w.s.prepare("select next_tick from world").get().next_tick);
   now=Math.max(now+1,deadline);
   const result=await tick(w.env,false);
   if(result.status==='model_error')throw Error('Queued tick attempted an unexpected model call');
   await advanceJourney(w.DB,new Date(),true);
 }
 row.queuedSteps=worldState(w.s).actionQueueStats?.queuedCompleted||0;
 assert.equal(requestCount,countBefore);
 now=decisionNow;
 const events=w.s.prepare('select id,action,content from events where id>? order by id').all(before);
 w.lastIds=new Set(events.map(e=>e.id));
 const after=worldState(w.s);
 row.initialGoalStep=old.currentGoal===seed.goal && events.some(e=>e.action==='RESTED');
 row.initialGoalCompleted=old.currentGoal===seed.goal && after.intentionProgress?.lastTransition?.operation==='complete' && !after.currentGoal;
 row.firstStepTurn=row.initialGoalStep?ord:0;
 row.arrivals=events.filter(e=>e.action==='TRAVEL_OK'&&/arrived at/i.test(e.content)).length;
 const arrivalAt=events.findIndex(e=>e.action==='TRAVEL_OK'&&/arrived at/i.test(e.content));
 const interaction=e=>/^(INSPECT_OK|ARTWORK_INSPECTED|EAT_OK|PICK_OK|SKETCH_(STARTED|DRAWN|FINISHED|REVIEWED)|OBJECT_NOTE_OK|PLANT_SEED_OK|WATER_PLOT_OK|HARVEST_CROP_OK|FLOWERS_PICKED|FLOWER_SEED_PLANTED|FILL_CAN_OK|SELL_ITEM_OK|PURCHASE_OK|WRITE_OK)$/.test(e.action||'');
 row.unfollowedArrivals=Number(w.sinceArrival && arrivalAt>=0 && !events.slice(0,arrivalAt).some(interaction));
 row.afterArrival=events.some((e,i)=>interaction(e)&&(w.sinceArrival||(arrivalAt>=0&&i>arrivalAt)));
 row.interaction=events.some(interaction);
 if(row.afterArrival)w.sinceArrival=false;
 if(row.arrivals && !row.afterArrival)w.sinceArrival=true;
 row.rest=events.some(e=>e.action==='RESTED');
 const j=events.find(e=>e.action==='WRITE_JOURNAL');
 row.journal=!!j;row.repeatJournal=!!j && similar(j.content,w.lastJournal);w.lastJournal=j?.content??null;
 row.goalChanged=old.currentGoal!==after.currentGoal;row.projectUpdates=events.filter(e=>['PROJECT_CREATED','PROJECT_UPDATED'].includes(e.action)).length;
 row.completed=(after.intentionProgress?.lastTransition?.operation==='complete' && JSON.stringify(after.intentionProgress?.lastTransition)!==JSON.stringify(old.intentionProgress?.lastTransition));
 row.repeatTravel=false;
 if(row.arrivals){const dest=JSON.stringify(point(w.s));row.repeatTravel=dest===w.lastDest;w.lastDest=dest}
 if(row.interaction)w.lastDest=null;
 row.failures=events.filter(e=>/ERROR|FAILED/.test(e.action||'')).length+Number(!!row.failed);
 row.travelWithoutInteraction=!!row.arrivals && w.sinceArrival;
 row.stepEvents=events.map(e=>e.action).filter(Boolean);
 row.position=point(w.s);row.fullness=Math.round(100*(1-after.emotions.hunger));
 assert.equal(hash([marker(other.s),point(other.s),worldState(other.s)]),peer);
 reports[arm].push(row);
}
try{
 for(ord=1;ord<=limit&&!stop;ord++){
  now=RealDate.parse(seed.at)+(ord-1)*180000;
  for(const label of ord%2?['four','one']:['one','four']){await turn(label);if(stop)break}
 }
 if(!paid)for(const a of Object.values(reports)){
   assert.equal(a.length,limit);assert(a[0].initialGoalStep);
   assert(a[2].queuedSteps===2,'Expected two executed queue steps');
 }
}finally{
 for(const [arm,rows] of Object.entries(reports)){
   const summary=xs=>Object.fromEntries(['initialGoalStep','initialGoalCompleted','arrivals','afterArrival','interaction','rest','journal','repeatJournal','repeatTravel','unfollowedArrivals','projectUpdates','goalChanged','completed','failures','input','output','costMicros'].map(k=>[k,xs.reduce((v,x)=>v+Number(x[k]||0),0)]));
   output(JSON.stringify({arm,turns:rows.length,blocks:Array.from({length:Math.ceil(rows.length/10)},(_,i)=>summary(rows.slice(i*10,i*10+10))),last25:rows.length===50?summary(rows.slice(25)):null,rows:rows.map(({turn,initialGoalStep,initialGoalCompleted,history,stepEvents,input,output})=>({turn,initialGoalStep,initialGoalCompleted,history,stepEvents,input,output}))}));
 }
 output(JSON.stringify({requestCount,paid,spent,stop}));
}
