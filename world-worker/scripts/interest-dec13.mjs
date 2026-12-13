import {buildSync} from 'esbuild'
import assert from 'node:assert/strict'
import {AsyncLocalStorage} from 'node:async_hooks'
import {mkdirSync,appendFileSync,writeFileSync,readFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
const paid=process.argv[2]==='run'
const log=console.log
console.log=()=>{}
const {outputFiles}=buildSync({stdin:{contents:'export {decide} from "./src/decision/decide"; export {quote} from "./src/api-budget"',resolveDir:new URL('../',import.meta.url).pathname},platform:'node',format:'esm',bundle:true,write:false})
const {decide,quote}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'))
const output='study-output'
if(paid){
 assert.equal(process.env.GITHUB_REF,'refs/heads/experiment/interest-dec13')
 assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1')
 assert.ok(process.env.OPENAI_API_KEY)
 assert.equal(JSON.parse(readFileSync('research/interest-dec13/launch.json')).screenMicroGBP,500000)
 mkdirSync(output,{recursive:true})
}
const scope=new AsyncLocalStorage(), remote=globalThis.fetch
let spent=0,held=0,stop=false,total=0,maxBytes=0,nextStart=0
const model='gpt-6-luna',dirs=['west','east']
const env={OPENAI_MODEL:model,OPENAI_API_KEY:'offline',COMPACT_CONTEXT:'true',INTENTION_PROGRESS:'true',STRUCTURED_THINKING:'true',
 DB:{prepare:()=>({bind:id=>({all:async()=>({results:[{id:id+100}]})})})}}
globalThis.fetch=async (url,init)=>{
 const s=scope.getStore()
 assert.equal(url,'https://api.openai.com/v1/responses')
 assert.equal(s.sent,undefined)
 s.sent=true
 const req=JSON.parse(init.body)
 assert.equal(req.model,model)
 assert.ok(req.tools.every(t=>t.type==='function'))
 const ctx=JSON.parse(req.input.slice(req.input.indexOf('\n\n{')+2))
 assert.equal(ctx.recentMemories.length,s.count)
 assert.ok(!/targetIndex|trialArm|correctSubject/.test(req.input))
 req.max_output_tokens=1200
 req.store=false
 const body=JSON.stringify(req)
 maxBytes=Math.max(maxBytes,Buffer.byteLength(body))
 assert.ok(Buffer.byteLength(body)<15000)
 const {reserve}=quote(body)
 if(!paid)return Response.json({output:[{type:'function_call',name:'inspect',arguments:JSON.stringify({direction:dirs[s.index%2],goal:null,intentDisposition:'keep'})}]})
 if(stop||spent+held+reserve>500000){stop=true;throw Error('Budget stop')}
 held+=reserve
 const start=Math.max(Date.now(),nextStart)
 nextStart=start+850
 await sleep(start-Date.now())
 if(stop){held-=reserve;throw Error('Stopped')}
 total++
 try{
  const r=await remote(url,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},body,signal:AbortSignal.timeout(60000)})
  if(!r.ok){log('HTTP',r.status);throw Error('provider')}
  const data=await r.json(),u=data.usage
  const i=u.input_tokens,o=u.output_tokens,c=u.input_tokens_details?.cached_tokens??0
  assert.ok(Number.isInteger(i)&&i>0&&Number.isInteger(o)&&o>=0&&c>=0&&c<=i)
  const cost=Math.ceil((i*.1+o*.5)*1.25)
  assert.ok(cost<=reserve)
  spent+=cost
  held-=reserve
  s.usage={i,o,c,cost}
  if(i>6000){stop=true;log('Input ceiling exceeded',i)}
  return Response.json(data)
 }catch(e){stop=true;log('Request stopped',e.name);throw e}
}
function context(labels,memories,linked,methods,age){
 const objects=labels.map((topic,j)=>({id:linked?topic:'station'+j,x:7+2*j,y:8,topic,method:methods[j],description:'Inspect to see the next pattern. No coins or food.'}))
 const menu={tools:['inspect'],inspectDirections:dirs,pickTreeIds:[],flowerPatchIds:[],heldFlowerKinds:[],heldFruit:[],vendingItemIds:[],inspectArtworkIds:[],sketchIds:[],projectIds:[],noteObjectIds:[],saleItems:[]}
 return {state:{currentGoal:null,currentActivity:null,tickCount:50,emotions:{hunger:.08,curiosity:.5}},history:[],workspace:[],perception:{position:{x:8,y:8},visibleObjects:objects,visibleTiles:[{x:7,y:8,object:true},{x:8,y:8},{x:9,y:8,object:true}],directions:dirs.map((direction,j)=>({direction,objectId:objects[j].id}))},
 memory:{seen:[],visited:[]},objects:[],pendingMessage:null,priority:{mode:'normal'},menu,food:{inventory:[],capacity:9,trees:[]},rate:0,vending:{inspected:false,items:[]},garden:{inventory:[],inventoryUsed:0,capacity:9,plots:[]},knownObjectIds:[],projects:[],creatorRequests:[],sketchbook:{owned:false,active:null,drawings:[]},oracleHistory:[],oracleEncounter:null,
 longTermMemories:memories.map((statement,j)=>({id:j+1,subject:labels[j],statement:age+statement,confidence:.8,status:'established',category:'observation',memory_kind:'semantic'})).filter((_,j)=>memories[j])}
}
const results=[]
async function choose(row,ctx,count){
 const s={index:row.step??row.flip,count}
 let choice=-1,action='invalid'
 try{
  const decision=await scope.run(s,()=>decide(env,ctx,{onRequest(){},onUsage(){}}))
  action=decision.toolCall?.name??decision.action
  if(action==='inspect'){choice=dirs.indexOf(decision.toolCall.direction);assert.ok(choice>=0)}
 }catch(e){
  if(!paid)throw e
  if(!s.usage){stop=true;log('Stopped before scoring',e.name);return null}
  log('Invalid decision',e.name);stop=true
 }
 const result={...row,choice,action,...s.usage}
 results.push(result)
 if(paid){
  appendFileSync(output+'/choices.jsonl',JSON.stringify(result)+'\n')
  if(results.length%25===0)log('Progress',results.length,'stage microGBP',spent)
 }
 return choice
}
const names=['shadows','petals','clouds','ripples','leaves','shells']
function pair(b){return [names[b%6],names[(b%6+1+Math.floor(b/6))%6]]}
const trials=[]
for(let b=0;b<25;b++)for(let k=0;k<4;k++)for(let t=1;t<=4;t++){
 const f=(k+3*b+t)%4,flip=f%2,arm=f>>1
 const labels=pair(b)
 const age=['Ten unrelated activities later. ','Thirty unrelated activities later. ','Next morning after sleep. '][b%3]
 const old=b%2?'viewer':'lens',fresh=b%2?'lens':'viewer'
 const methods=['viewer','viewer']
 if(t===4){methods[flip]=arm?fresh:old;methods[1-flip]=arm?old:fresh}
 const memories=labels.map((_,j)=>{
  const up=j===flip
  const seq=up?'00011101':'01010101'
  const raw='Past predictions in order (1 correct, 0 incorrect): '+seq+'.'
  if(t===3)return (arm?raw:'Earlier session completed and archived. ' )+' Most recent eight predictions: 01010101 (1 correct).'
  if(t===4)return 'Previously explored with '+old+'. '+raw
  return raw+(t===2&&arm?' First four and last four correct: '+(up?'1 then 3.':'2 then 2.'):'')
 })
 const linked=t!==1||arm===1
 const ctx=context(labels,memories,linked,methods,t===3?age:'Ten unrelated activities later. ')
 // In E01 change recall only: keep the opaque IDs in perception in both arms.
 if(t===1&&arm){
  ctx.perception.visibleObjects.forEach((o,j)=>{o.id='station'+j})
  ctx.perception.directions.forEach((d,j)=>{d.objectId='station'+j})
  ctx.longTermMemories.forEach((m,j)=>{m.statement=labels[j]+'. '+m.statement;m.subject='station'+j})
 }
 trials.push(()=>choose({t,b,flip,arm},ctx,linked?2:0))
}
async function world(b,arm){
 const labels=pair(b),seen=['',''],equal=[0,0]
 for(let step=0;step<20&&!stop;step++){
  const ctx=context(labels,seen.map(x=>x?'Patterns observed in order: '+x:''),true,['viewer','viewer'],step>=12?'After ten unrelated activities. ':'')
  if(step===12)log('Delayed fork',b,arm,seen.map(x=>x.length))
  const j=await choose({t:5,b,arm,step},ctx,seen.filter(Boolean).length)
  if(j===0||j===1){
   const seq=step>=12?'ABBAABAB':arm===j?'ABABABABABAB':'ABBBAABAABBA'
   seen[j]+=seq[step>=12?equal[j]++:seen[j].length]
  }
 }
}
async function pool(tasks){
 await Promise.all(Array.from({length:4},async()=>{while(!stop&&tasks.length)await tasks.shift()()}))
}
await pool(trials)
log('Screen',results.length,spent,held,maxBytes)
const screen={spent,held}
if(!stop&&results.length===400){
 spent=0
 await pool(Array.from({length:15},(_,i)=>()=>world(Math.floor(i/3),i%3)))
}
log('Finished',results.length,screen,spent,held,total)
if(!paid)assert.equal(results.length,700)
const sum=a=>a.reduce((x,y)=>x+y,0)
const mean=a=>a.length?sum(a)/a.length:null
const fmt=x=>x===null?'—':(x*100).toFixed(1)+'%'
let seed=70331
function ci(d){
 const a=Array.from({length:5000},()=>mean(d.map(()=>{
  seed=(Math.imul(1664525,seed)+1013904223)>>>0
  return d[Math.floor(seed*d.length/4294967296)]
 }))).sort((a,b)=>a-b)
 return [a[124],a[4874]].map(fmt).join(' to ')
}
const report=['# Nimo · controlled choice study',paid?'Model decisions':'Offline validation only',
 'Completed '+results.length+' of 700. Conservative model cost £'+((screen.spent+(results.length>400?spent:0))/1e6).toFixed(5)+'. Unresolved reservations £'+(held/1e6).toFixed(5)+'.',
 'Each screen swaps the history between two adjacent subjects. Other actions remain in the denominator. Intervals resample matched blocks and are exploratory.',
 '|Screen|Complete blocks|Control target|Variant target|Difference (pp)|95% bootstrap|Control other|Variant other|',
 '|---|---|---|---|---|---|---|---|']
for(let t=1;t<=4;t++){
 const blocks=Array.from({length:25},(_,b)=>results.filter(r=>r.t===t&&r.b===b&&r.action!=='invalid')).filter(x=>x.length===4)
 if(!blocks.length)continue
 const rate=(a,k)=>mean(a.filter(r=>r.arm===k).map(r=>Number(r.choice===r.flip)))
 const a=blocks.flat(),d=blocks.map(x=>rate(x,1)-rate(x,0))
 const other=k=>fmt(mean(a.filter(r=>r.arm===k).map(r=>Number(r.choice===-1))))
 report.push('|'+['','E01 linked recall','E02 counts shown','E03 earlier evidence restored','E04 changed instrument'][t]+'|'+[blocks.length,fmt(rate(a,0)),fmt(rate(a,1)),(mean(d)*100).toFixed(1),ci(d),other(0),other(1)].join('|')+'|')
}
report.push('','E05 uses five matched triplets. Each clone makes 12 free choices with assigned patterns, then 8 with equal new sequences. Each inspection reveals one symbol. No topic-specific reward.','|Pair|West regular: west rate|East regular: west rate|Control: west rate|','|---|---|---|---|')
const diffs=[]
for(let b=0;b<5;b++){
 const rates=[0,1,2].map(arm=>{
  const a=results.filter(r=>r.t===5&&r.b===b&&r.arm===arm&&r.step>=12&&r.action!=='invalid')
  return a.length===8?mean(a.map(r=>Number(r.choice===0))):null
 })
 if(rates.every(x=>x!==null))diffs.push(rates[0]-rates[1])
 report.push('|'+pair(b).join('/')+'|'+rates.map(fmt).join('|')+'|')
}
report.push('Mean within-pair west-rate difference (west regular minus east regular): '+fmt(mean(diffs)),
 'E03 simulates elapsed time in memory text. E04 changes the instrument on an inspection station. These do not establish real overnight retention or cross-tool transfer. E05 has only five independent triplets.',
 'Input tokens '+sum(results.map(r=>r.i||0))+', cached '+sum(results.map(r=>r.c||0))+', output '+sum(results.map(r=>r.o||0))+'.')
const markdown=report.join('\n')
log(markdown)
if(paid){
 writeFileSync(output+'/summary.md',markdown)
 appendFileSync(process.env.GITHUB_STEP_SUMMARY,markdown)
 if(stop||results.length!==700)process.exitCode=1
}
