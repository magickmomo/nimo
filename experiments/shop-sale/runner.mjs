import {createRequire} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const [root,input,mode]=process.argv.slice(2);
assert(['smoke','rehearse','approved-100-usd-0.25'].includes(mode));
const paid=mode.startsWith('approved'), limit=mode==="smoke"?10:50;
if(paid)assert(process.env.GITHUB_ACTIONS==='true' && process.env.GITHUB_RUN_ATTEMPT==='1' && process.env.OPENAI_API_KEY);
const seed=JSON.parse(fs.readFileSync(input));
assert(seed.at==="2026-12-12T11:41:10.883Z" && seed.model==="gpt-6-luna");
seed.goal="Take my crops to the general store and sell them.";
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
const {tick,advanceJourney,beginJourney}=await loadWorldWorker();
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
async function clone(){
 const {sqlite:s,DB}=isolatedWorld(), run=(q,...p)=>s.prepare(q).run(...p);
 s.function('strftime',(fmt,arg)=>{assert(arg==='now' && fmt==='%Y-%m-%dT%H:%M:%fZ');return new Date().toISOString()});
 run("update world set state=json_set(state,'$.emotions.hunger',?,'$.emotions.curiosity',?,'$.currentGoal',null,'$.lastTick',?)",1-seed.needs.fullness/100,seed.needs.curiosity/100,seed.at);
 run('update world_position set x=?,y=?',seed.position.x-1,seed.position.y-1);
 run('update world_settings set hunger_rate=?',seed.rate);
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
 // Counterfactual warm-up uses the real journey engine. The sale has not started.
 const t0=now;now-=15*60_000;
 await beginJourney(DB,point(s),{x:10,y:4},new Date());
 const journey=await advanceJourney(DB,new Date(),true);
 assert.equal(journey.status,'completed');
 const arrival=s.prepare("select id,content from events where action='TRAVEL_OK' order by id desc limit 1").get();
 assert(/arrived at/.test(arrival.content));
 const attempt={tick:2,action:'travel_to_object',status:'observed',eventId:arrival.id,outcome:arrival.content,intentionSince:1};
 const progress={since:1,lastTransition:{tick:1,operation:'set',goal:seed.goal,evidenceEventIds:[]},attempts:[attempt]};
 run("update world set state=json_set(state,'$.currentGoal',?,'$.tickCount',6,'$.intentionProgress',json(?),'$.rewardCursor',(select coalesce(max(id),0) from world_rewards))",seed.goal,JSON.stringify(progress));
 for(const text of ['I stopped beside the shop.','The garden is quiet here.','I can see the shop from here.','I am still beside the shop.']){
  now+=180000;run("insert into events(kind,action,content) values('thought','WRITE_JOURNAL',?)",text);
 }
 now=t0;
 return {s,DB,arrival:arrival.id,env:{...originalFlags,DB,OPENAI_MODEL:seed.model,OPENAI_API_KEY:'offline-transport'},lastDest:null,lastJournal:null,sinceArrival:true,lastIds:new Set([marker(s)])};
}
for(const a of ['four','one'])worlds[a]=await clone();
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
  assert(c.recentExperiences.length===4 && c.recentExperiences.every(e=>e.action==="WRITE_JOURNAL"));assert(c.intentionProgress.attempts.some(a=>a.forCurrentIntention && a.eventId===worlds[arm].arrival));
  assert.deepEqual(c.needsPercent,seed.needs);assert.deepEqual(c.perception.position,{x:11,y:5});
  assert.equal(c.currentIntention,seed.goal);assert(r.tools.some(t=>t.name==='sell_item'));
  assert.equal(c.projects.length,2);assert.equal(c.recentMemories.length,3);
 }
 row.guardThink=r.tools.some(t=>t.name==='think');
 if(arm==='one'){const w=worlds[arm],ledger=w.s.prepare('select id,created_at as "when",kind,action,substr(content,1,500) as content from events order by id desc limit 160').all();
 c.recentExperiences=select(c.recentExperiences,ledger,w.lastIds,c.currentIntention,c.intentionProgress?.attempts??[]);lines[n]=JSON.stringify(c);r.input=lines.join('\n')}
 if(ord===1 && arm==='one')assert.deepEqual(c.recentExperiences.map(e=>e.id),[...worlds.one.lastIds,worlds.one.arrival]);
 row.history=c.recentExperiences.length;row.called=true;row.maxInputBytes=Buffer.byteLength(JSON.stringify(r));
 const body=JSON.stringify(r),reserve=price(Buffer.byteLength(body)+4096,r.max_output_tokens);
 if(paid && spent+reserve>250000){stop=true;throw Error('Cap');}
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
 if(ord===1){name='sell_item';args={item:'crop',goal:null,intentDisposition:'keep'}}
 if(ord===3){name='plan_actions';args={first:'travel_to_object:tree_004',next:[{action:'pick_fruit',target:'tree_004',seed:null},{action:'eat_fruit',target:'amber',seed:null}]}}
 if(ord===2){name='confirm_sale';args={quantity:4,goal:null,intentDisposition:'keep'}}
 return Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
};
function tokens(s){return new Set((s||'').toLowerCase().match(/[a-z]{3,}/g)||[])}
function similar(a,b){const x=tokens(a),y=tokens(b);return [...x].filter(t=>y.has(t)).length/Math.max(1,new Set([...x,...y]).size)>=0.45}
async function turn(label){
 arm=label;const w=worlds[arm],other=worlds[arm==='four'?'one':'four'];
 const peer=hash([marker(other.s),point(other.s),worldState(other.s)]);
 const coins=()=>w.s.prepare('select coins from vending_state where id=1').get().coins;
 const crops=()=>w.s.prepare("select count(*) n from garden_inventory where kind='crop'").get().n;
 const coinsBefore=coins(),cropsBefore=crops();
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
 row.saleRecords=events.filter(e=>e.action==='SELL_ITEM_OK').map(e=>{const m=e.content.match(/Sold (\d+) × (.+?) for (\d+) coin/);assert(m);return {quantity:+m[1],item:m[2],proceeds:+m[3]}});
 row.coinsBefore=coinsBefore;row.coinsAfter=coins();row.cropsBefore=cropsBefore;row.cropsAfter=crops();
 row.originalExit=old.currentGoal===seed.goal && after.currentGoal!==seed.goal ? (after.intentionProgress?.lastTransition?.tick===after.tickCount?after.intentionProgress.lastTransition.operation:'changed'):null;
 row.initialGoalStep=old.currentGoal===seed.goal && row.saleRecords.some(s=>s.item.includes('crop')||cropsBefore>crops());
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
   assert.equal(a.length,limit);assert(a[0].stepEvents.includes('SELL_QUANTITY_REQUEST'));assert(a[1].saleRecords[0].quantity===4 && a[1].coinsAfter>a[1].coinsBefore && a[1].cropsAfter===0);
   assert(a[2].queuedSteps===2,'Expected two executed queue steps');
 }
}finally{
 for(const [arm,rows] of Object.entries(reports)){
   const summary=xs=>Object.fromEntries(['initialGoalStep','initialGoalCompleted','arrivals','afterArrival','interaction','rest','journal','repeatJournal','repeatTravel','unfollowedArrivals','projectUpdates','goalChanged','completed','failures','input','output','costMicros'].map(k=>[k,xs.reduce((v,x)=>v+Number(x[k]||0),0)]));
   output(JSON.stringify({arm,turns:rows.length,blocks:Array.from({length:Math.ceil(rows.length/10)},(_,i)=>summary(rows.slice(i*10,i*10+10))),last25:rows.length===50?summary(rows.slice(25)):null,sales:rows.filter(r=>r.saleRecords.length).map(({turn,saleRecords,coinsBefore,coinsAfter,cropsBefore,cropsAfter})=>({turn,saleRecords,coinsBefore,coinsAfter,cropsBefore,cropsAfter})),exits:rows.filter(r=>r.originalExit).map(r=>[r.turn,r.originalExit]),quotes:rows.filter(r=>r.stepEvents.includes('SELL_QUANTITY_REQUEST')).map(r=>r.turn),coins:[rows[0]?.coinsBefore,rows.at(-1)?.coinsAfter],crops:[rows[0]?.cropsBefore,rows.at(-1)?.cropsAfter],firstHistory:rows[0]?.history}));
 }
 output(JSON.stringify({requestCount,paid,spent,stop}));
}
