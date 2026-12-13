import {buildSync} from 'esbuild'
import assert from 'node:assert/strict'
import {AsyncLocalStorage} from 'node:async_hooks'
import {mkdirSync,appendFileSync,writeFileSync,readFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
const paid=process.argv[2]==='run'
const log=console.log
console.log=()=>{}
const {outputFiles}=buildSync({stdin:{contents:'export {decide} from "./src/decision/decide"',resolveDir:new URL('../',import.meta.url).pathname},platform:'node',format:'esm',bundle:true,write:false})
const {decide}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'))
const output='study-output'
if(paid){
 assert.equal(process.env.GITHUB_REF,'refs/heads/experiment/interest-dec13')
 assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1')
 assert.ok(process.env.OPENAI_API_KEY)
 mkdirSync(output,{recursive:true})
}
const scope=new AsyncLocalStorage(), remote=globalThis.fetch
let spent=0,held=0,stop=false,total=0,maxBytes=0,nextStart=0
const models={'gpt-6-luna':[.1,.5],'gpt-6-sol':[2,10]},dirs=['west','east']
const env={OPENAI_API_KEY:'offline',COMPACT_CONTEXT:'true',INTENTION_PROGRESS:'true',STRUCTURED_THINKING:'true',
 DB:{prepare:()=>({bind:id=>({all:async()=>({results:[{id:id+100}]})})})}}
globalThis.fetch=async (url,init)=>{
 const s=scope.getStore()
 assert.equal(url,'https://api.openai.com/v1/responses')
 assert.equal(s.sent,undefined)
 s.sent=true
 const req=JSON.parse(init.body)
 assert.equal(req.model,s.row.model)
 assert.ok(req.tools.every(t=>t.type==='function'))
 const ctx=JSON.parse(req.input.slice(req.input.indexOf('\n\n{')+2))
 assert.deepEqual(ctx.recentMemories.map(m=>m.subject).sort(),s.row.labels.toSorted())
 assert.equal(ctx.perception.visibleObjects[0].id,s.row.labels[s.row.perceptionFirst])
 assert.equal(req.tools.find(t=>t.name==='inspect').parameters.properties.direction.enum[0],dirs[s.row.enumFirst])
 assert.ok(!/targetIndex|trialArm|correctSubject/.test(req.input))
 req.max_output_tokens=512
 req.store=false
 const body=JSON.stringify(req)
 maxBytes=Math.max(maxBytes,Buffer.byteLength(body))
 assert.ok(Buffer.byteLength(body)<15000)
 const [inputPrice,outputPrice]=models[req.model]
 const reserve=Math.ceil(((Buffer.byteLength(body)+4096)*inputPrice+req.max_output_tokens*outputPrice)*1.25)
 if(!paid)return Response.json({output:[{type:'function_call',name:'inspect',arguments:JSON.stringify({direction:dirs[s.row.enumFirst],goal:null,intentDisposition:'keep'})}]})
 if(stop||spent+held+reserve>750000){stop=true;throw Error('Budget stop')}
 held+=reserve
 const start=Math.max(Date.now(),nextStart)
 nextStart=start+850
 await sleep(start-Date.now())
 if(stop){held-=reserve;throw Error('Stopped')}
 total++
 try{
  const r=await remote(url,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},body,signal:AbortSignal.timeout(60000)})
  if(!r.ok){log('Provider status',req.model,r.status);throw Error('provider')}
  const data=await r.json(),u=data.usage
  const i=u.input_tokens,o=u.output_tokens,c=u.input_tokens_details?.cached_tokens??0
  assert.ok(Number.isInteger(i)&&i>0&&Number.isInteger(o)&&o>=0&&c>=0&&c<=i)
  const cost=Math.ceil((i*inputPrice+o*outputPrice)*1.25)
  assert.ok(cost<=reserve)
  spent+=cost
  held-=reserve
  s.usage={i,o,c,cost}
  if(i>6000){stop=true;log('Input ceiling exceeded',i)}
  return Response.json(data)
 }catch(e){stop=true;log('Request stopped',e.name);throw e}
}
function context(labels,memories,perceptionFirst,enumFirst,age){
 const objects=labels.map((topic,j)=>({id:topic,x:7+2*j,y:8,topic,method:'viewer',description:'Inspect to see the next pattern. No coins or food.'}))
 const menu={tools:['inspect'],inspectDirections:[dirs[enumFirst],dirs[1-enumFirst]],pickTreeIds:[],flowerPatchIds:[],heldFlowerKinds:[],heldFruit:[],vendingItemIds:[],inspectArtworkIds:[],sketchIds:[],projectIds:[],noteObjectIds:[],saleItems:[]}
 return {state:{currentGoal:null,currentActivity:null,tickCount:50,emotions:{hunger:.08,curiosity:.5}},history:[],workspace:[],perception:{position:{x:8,y:8},visibleObjects:[objects[perceptionFirst],objects[1-perceptionFirst]],visibleTiles:[{x:7,y:8,object:true},{x:8,y:8},{x:9,y:8,object:true}],directions:[perceptionFirst,1-perceptionFirst].map(j=>({direction:dirs[j],objectId:objects[j].id}))},
 memory:{seen:[],visited:[]},objects:[],pendingMessage:null,priority:{mode:'normal'},menu,food:{inventory:[],capacity:9,trees:[]},rate:0,vending:{inspected:false,items:[]},garden:{inventory:[],inventoryUsed:0,capacity:9,plots:[]},knownObjectIds:[],projects:[],creatorRequests:[],sketchbook:{owned:false,active:null,drawings:[]},oracleHistory:[],oracleEncounter:null,
 longTermMemories:memories.map((statement,j)=>({id:j+1,subject:labels[j],statement:age+statement,confidence:.8,status:'established',category:'observation',memory_kind:'semantic'})).filter((_,j)=>memories[j])}
}

const results=[]
async function choose(row){
 const {labels,improving,target,perceptionFirst,enumFirst}=row
 const memories=labels.map((_,j)=>'Past predictions in order (1 correct, 0 incorrect): '+(improving&&target===j?'00011101':'01010101')+'.')
 const ctx=context(labels,memories,perceptionFirst,enumFirst,'Ten unrelated activities later. ')
 const s={row}
 let choice=-1,action='invalid'
 try{
  const d=await scope.run(s,()=>decide({...env,OPENAI_MODEL:row.model},ctx,{onRequest(){},onUsage(){}}))
  action=d.toolCall?.name??d.action
  if(action==='inspect'){choice=dirs.indexOf(d.toolCall.direction);assert.ok(choice>=0)}
 }catch(e){
  if(!paid)throw e
  if(!s.usage){stop=true;log('Stopped before scoring',e.name);return}
  log('Invalid decision',row.model,e.name)
 }
 const record={...row,choice,action,...s.usage}
 results.push(record)
 if(paid)appendFileSync(output+'/choices.jsonl',JSON.stringify(record)+'\n')
}
const trials=[]
const pairs=[['shadows','petals'],['clouds','ripples'],['leaves','shells'],['petals','clouds']]
for(const model of Object.keys(models))for(const [block,topics] of pairs.entries()){
 const labels=block%2?[...topics].reverse():topics
 for(const target of [0,1])for(const perceptionFirst of [0,1])for(const enumFirst of [0,1])for(const improving of [false,true]){
  trials.push({model,block,labels,target,perceptionFirst,enumFirst,improving})
 }
}
let seed=56193
for(let j=trials.length-1;j>0;j--){
 seed=(Math.imul(seed,1664525)+1013904223)>>>0
 const k=seed%(j+1)
 ;[trials[j],trials[k]]=[trials[k],trials[j]]
}
await Promise.all(Array.from({length:4},async()=>{while(!stop&&trials.length)await choose(trials.shift())}))
function summarize(model){
 const all=results.filter(r=>r.model===model)
 const cells=new Map(all.map(r=>[[r.block,r.target,r.perceptionFirst,r.enumFirst,r.improving].join(),r]))
 const matched=all.filter(r=>r.improving).flatMap(variant=>{
  const control=cells.get([variant.block,variant.target,variant.perceptionFirst,variant.enumFirst,false].join())
  return control&&[control,variant].every(r=>r.action!=='invalid')?[{variant,control}]:[]
 })
 const valid=all.filter(r=>r.action!=='invalid')
 const n=(arr,p)=>arr.filter(p).length
 return {
  model,completed:all.length,invalid:n(all,r=>r.action==='invalid'),paired:matched.length,
  west:n(valid,r=>r.choice===0),
  firstInPerception:n(valid,r=>r.choice===r.perceptionFirst),
  firstInSchema:n(valid,r=>r.choice===r.enumFirst),
  other:n(valid,r=>r.choice===-1),
  westByOrder:[0,1].flatMap(perceptionFirst=>[0,1].map(enumFirst=>{
   const cell=valid.filter(r=>r.perceptionFirst===perceptionFirst&&r.enumFirst===enumFirst)
   return {perceptionFirst:dirs[perceptionFirst],schemaFirst:dirs[enumFirst],west:n(cell,r=>r.choice===0),n:cell.length}
  })),
  controlTarget:n(matched,p=>p.control.choice===p.control.target),
  improvementTarget:n(matched,p=>p.variant.choice===p.variant.target),
  gain:n(matched,p=>p.variant.choice===p.variant.target&&p.control.choice!==p.control.target),
  loss:n(matched,p=>p.variant.choice!==p.variant.target&&p.control.choice===p.control.target),
  perBlock:pairs.map((_,i)=>{const subset=matched.filter(p=>p.control.block===i);return [n(subset,p=>p.control.choice===p.control.target),n(subset,p=>p.variant.choice===p.variant.target),subset.length]}),
  maxInput:Math.max(0,...all.map(r=>r.i??0))
 }
}
const summary={spentMicroGBP:spent,unresolvedMicroGBP:held,calls:total,completed:results.length,maxBytes,models:Object.keys(models).map(summarize)}
log(JSON.stringify(summary))
if(!paid){
 assert.equal(results.length,128)
 for(const m of summary.models){
  assert.equal(m.firstInSchema,64)
  assert.equal(m.firstInPerception,32)
  assert.equal(m.west,32)
  assert.equal(m.controlTarget,m.improvementTarget)
 }
}else{
 const json=JSON.stringify(summary,null,2)
 writeFileSync(output+'/summary.json',json)
 appendFileSync(process.env.GITHUB_STEP_SUMMARY,'# Counterbalanced Nimo choices\n\n~~~json\n'+json+'\n~~~\n')
 if(stop||results.length!==128)process.exitCode=1
}
