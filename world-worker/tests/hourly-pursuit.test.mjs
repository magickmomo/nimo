import test from "node:test";
import assert from "node:assert/strict";
import {hourlyController,planningContext,plannerRequest,validatePlan,HOUR_MS,matchesCompletionEvent} from "../scripts/hourly-pursuit.mjs";
const raw={at:"2026-12-20T06:00:00Z",history:[{id:1,kind:"visitor",content:"private"},{id:2,kind:"tool",action:"PICK_OK",created_at:"2026-12-20T05:50:00Z",content:"picked"}],projects:[],memories:[],tools:["inspect"],menu:{tools:["inspect"]}};
const answer={candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],selected:{type:"interest",goal:"Inspect an object",why:"Learn about the garden",successCriteria:["An inspection succeeds"],firstStep:"Travel to an object",completionProof:null}};
test("hourly context uses factual outcome counts and excludes visitor messages",()=>{
 const ctx=planningContext(raw);assert.equal(ctx.recentOutcomeCounts.PICK_OK,1);assert.equal(ctx.recentEvidence.length,1);assert.ok(!JSON.stringify(ctx).includes("private"));
});
test("invalid or passive plans are rejected",()=>{
 assert.throws(()=>validatePlan({...answer,selected:{...answer.selected,goal:"Rest for an hour"}}));
 assert.throws(()=>validatePlan({...answer,selected:{...answer.selected,successCriteria:[]}}));
});
test("hourly plans permit six success criteria but still reject seven and empty lists",()=>{
 const criteria=["Sell carried produce","Buy seeds","Plant seeds","Refill can","Water plot","Harvest mature crop"];
 const schema=plannerRequest(planningContext(raw)).text.format.schema.properties.selected.properties.successCriteria;
 assert.equal(schema.minItems,1);assert.equal(schema.maxItems,6);
 for(const n of [1,4,5,6]){
  const plan={...answer,selected:{...answer.selected,successCriteria:criteria.slice(0,n)}};
  assert.equal(validatePlan(plan).successCriteria.length,n);
 }
 for(const invalid of [[],[...criteria,"Sell harvest"],[...criteria.slice(0,5),"x".repeat(241)]]){
  assert.throws(()=>validatePlan({...answer,selected:{...answer.selected,successCriteria:invalid}}),/Invalid hourly pursuit/);
 }
});
test("one selection per hour, renew at boundary with previous pursuit",async()=>{
 let calls=0;
 const controller=hourlyController({choose:async request=>{calls++;assert.equal(request.reasoning.effort,"high");if(calls===2)assert.equal(JSON.parse(request.input[1].content).previousPursuit.goal,answer.selected.goal);return answer;}});
 const t=Date.parse(raw.at);
 assert.equal((await controller(raw,new Date(t))).rotated,true);
 assert.equal((await controller(raw,new Date(t+HOUR_MS-1))).rotated,false);
 assert.equal((await controller(raw,new Date(t+HOUR_MS))).rotated,true);
 assert.equal(calls,2);
});

test("completed hourly pursuit retires once, uses new receipts only, and replans at the original hour",async()=>{
 const t=Date.parse(raw.at),closures=[];let calls=0;
 const proof={events:[{action:"EAT_OK",contains:"amber"}],minimumFullness:50,minimumCoins:null,maximumBagUsed:null};
 const selected={...answer.selected,goal:"Eat amber fruit to restore fullness",completionProof:proof};
 const controller=hourlyController({onClose:e=>closures.push(e),choose:async request=>{
    calls++;if(calls===2){const p=JSON.parse(request.input[1].content).previousPursuit;assert.equal(p.status,"completed");}
    return {...answer,selected};
 }});
 const event=(id,action,content,offset)=>({id,kind:"tool",action,content,created_at:new Date(t+offset).toISOString()});
 const old=event(3,"EAT_OK","Ate amber fruit",-1000);
 const ctx={...raw,history:[old,...raw.history],fullness:20};
 assert.equal((await controller(ctx,new Date(t))).pursuit.goal,selected.goal);
 assert.equal((await controller({...ctx,fullness:90},new Date(t+1000))).rotated,false,"old evidence cannot complete");
 const failed=event(4,"EAT_FAILED","Ate amber fruit",1000),wrong=event(5,"EAT_OK","Ate blue fruit",2000);
 assert.ok((await controller({...ctx,history:[failed,wrong],fullness:90},new Date(t+3000))).pursuit);
 const right=event(6,"EAT_OK","Ate amber fruit",4000);
 assert.ok((await controller({...ctx,history:[right],fullness:40},new Date(t+5000))).pursuit,"counter must be met");
 const result=await controller({...ctx,history:[],fullness:55},new Date(t+6000));
 assert.equal(result.pursuit,undefined);assert.equal(result.rotated,true);assert.equal(result.completed,true);
 assert.equal((await controller(ctx,new Date(t+7000))).rotated,false);
 assert.equal(calls,1);assert.deepEqual(closures[0].evidenceIds,[6]);
 assert.equal((await controller(ctx,new Date(t+HOUR_MS))).rotated,true);
 assert.equal(calls,2);
});

test("crop completion requires distinct ordered committed receipts and coin threshold, not a sale quote",async()=>{
 const t=Date.parse(raw.at),proof={events:[{action:"HARVEST_CROP_OK",contains:"carrot"},{action:"SELL_ITEM_OK",contains:"carrot"}],minimumFullness:null,minimumCoins:8,maximumBagUsed:null};
 const controller=hourlyController({choose:async()=>({...answer,selected:{...answer.selected,completionProof:proof}})});
 const event=(id,action)=>({id,kind:"tool",action,content:action==="SELL_ITEM_OK"?"SELL_ITEM OK: Sold 1 × carrot for 5 coin(s); freed 1 bag slot(s).":"carrot",created_at:new Date(t+id*1000).toISOString()});
 await controller({...raw,garden:{coins:6}},new Date(t));
 const quote=event(3,"SELL_QUANTITY_REQUEST"),harvest=event(4,"HARVEST_CROP_OK");
 assert.ok((await controller({...raw,history:[quote,harvest],garden:{coins:8}},new Date(t+5000))).pursuit);
 const sale=event(5,"SELL_ITEM_OK");
 assert.ok((await controller({...raw,history:[sale],garden:{coins:7}},new Date(t+6000))).pursuit);
 assert.equal((await controller({...raw,history:[],garden:{coins:8}},new Date(t+7000))).pursuit,undefined);
});


test("canonical sale facts match the generic crop target but never fruit, a quote or a different named item",()=>{
 const check=(contains,content,action="SELL_ITEM_OK")=>matchesCompletionEvent({action:"SELL_ITEM_OK",contains},{kind:"tool",action,content},{});
 const sale=(label,price)=>"SELL_ITEM OK: Sold 1 × "+label+" for "+price+" coin(s); freed 1 bag slot(s).";
 assert.equal(check("crop",sale("turnip",3)),true);
 assert.equal(check("crop",sale("carrot",5)),true);
 assert.equal(check("turnip",sale("turnip",3)),true);
 assert.equal(check("crop",sale("amber fruit",1)),false);
 assert.equal(check("crop",sale("picked wildflower",1)),false);
 assert.equal(check("carrot",sale("turnip",3)),false);
 assert.equal(check("crop",sale("turnip",3),"SELL_QUANTITY_REQUEST"),false);
 assert.equal(check("crop",sale("turnip",99)),false);
});
test("sketch proof matches committed drawing ID to title and rejects abandoned or ambiguous drawings",()=>{
 const drawings=[{id:42,title:"Red-Fruited Pause",status:"finished"},{id:43,title:"Other sketch",status:"finished"}];
 const check=(action,content,contains="Red-Fruited Pause",rows=drawings)=>matchesCompletionEvent({action,contains},{kind:"tool",action,content},{sketchbook:{drawings:rows}});
 assert.equal(check("SKETCH_STARTED","Started sketch: Red-Fruited Pause. Paper #fff. Intention: study a tree"),true);
 assert.equal(check("SKETCH_DRAWN","Added 3 pencil strokes to sketch #42; total 3."),true);
 assert.equal(check("SKETCH_DRAWN","Added 3 drawing marks to sketch #42; total 3."),true);
 assert.equal(check("SKETCH_FINISHED","Finished drawing #42"),true);
 assert.equal(check("SKETCH_FINISHED","Finished drawing #43"),false);
 assert.equal(check("GALLERY_ARTWORK_HUNG","Hung finished drawing #42 on the gallery wall."),true);
 assert.equal(check("GALLERY_ARTWORK_HUNG","Hung finished drawing #43 on the gallery wall."),false);
 assert.equal(check("GALLERY_ARTWORK_HUNG","Hung finished drawing #42 on the gallery wall.","#42"),true);
 assert.equal(check("GALLERY_ARTWORK_HUNG","Hung finished drawing #42 on the gallery wall.","#4"),false);
 assert.equal(check("GALLERY_ARTWORK_HUNG","Hung finished drawing #42 on the gallery wall.","Red-Fruited Pause",[...drawings,{id:44,title:"Red-Fruited Pause"}]),false);
 assert.equal(check("GALLERY_ARTWORK_HUNG","Tried to hang finished drawing #42",null),false);
 assert.equal(check("SKETCH_FINISHED","Abandoned sketch #42",null),false);
 assert.equal(check("SKETCH_FINISHED","Finished drawing #42","Red-Fruited Pause",[...drawings,{id:44,title:"Red-Fruited Pause"}]),false);
});

test("planning context includes bounded measured evidence and prior milestones",()=>{
 const ctx=planningContext({...raw,observedActionHistory:["eat_fruit(amber): fullness +35 (n=2)"],
   recentPursuits:[{goal:"Harvest turnip",status:"completed"},{goal:"Sell turnip",status:"completed"},
     {goal:"Older goal",status:"expired"}]});
 assert.equal(ctx.observedActionHistory.length,1);
 assert.equal(ctx.recentPursuits.length,2);
 assert.equal(ctx.recentPursuits[0].status,"completed");
 assert.ok(!JSON.stringify(ctx).includes("Older goal"));
});

test("a full planner context stays within the compact byte budget",()=>{
 const objects=Array.from({length:40},(_,i)=>({id:"object_"+i,kind:"tree",x:i%16,y:1,
   label:"Tree "+i,note:"A long observation of the garden. ".repeat(12)}));
 const memories=Array.from({length:24},(_,i)=>({id:i,subject:"garden "+i,statement:"A useful remembered outcome. ".repeat(20),confidence:0.9,status:"established"}));
 const history=Array.from({length:80},(_,i)=>({id:i+10,kind:"tool",action:"INSPECT_OK",created_at:raw.at,content:"Observed the garden. ".repeat(20)}));
 const ctx=planningContext({...raw,objects,memories,history});
 assert.ok(Buffer.byteLength(JSON.stringify(ctx))<=18000);
 assert.equal(ctx.knownObjects.length,40);
 assert.equal(ctx.recentOutcomeCounts.INSPECT_OK,80);
});

test("essential world state may exceed the compact target but not the existing hard ceiling",()=>{
 const fixture=size=>({at:"2026-12-21T09:00:00Z",history:[],projects:[],memories:[],
   observedActionHistory:["eat_item(amber): fullness +35 (n=1)"],garden:{state:"x".repeat(size)}});
 const bytes=ctx=>Buffer.byteLength(JSON.stringify(ctx));
 assert.ok(bytes(planningContext(fixture(100)))<18000);
 const large=planningContext(fixture(20000));
 assert.ok(bytes(large)>18000&&bytes(large)<=42000);
 assert.equal(large.garden.state.length,20000);
 assert.deepEqual(large.observedActionHistory,["eat_item(amber): fullness +35 (n=1)"]);
 assert.throws(()=>planningContext(fixture(43000)),/Hourly context exceeds maximum/);
});

test("dry-run review receipt verifies only exact utility ID, never a passed test",()=>{
 const receipt={kind:"tool",action:"CREATED_TOOL_TEST_REQUESTED",content:"Test requested for plot-check (revision 2). Code execution is disabled; nothing ran or passed."};
 const check=(contains,event=receipt)=>matchesCompletionEvent({action:"CREATED_TOOL_TEST_REQUESTED",contains},event,{});
 assert.equal(check("plot-check"),true);
 assert.equal(check("plot"),false);
 assert.equal(check(null),false);
 assert.equal(check("plot-check",{...receipt,kind:"thought"}),false);
 assert.equal(check("plot-check",{...receipt,action:"CREATED_TOOL_OK"}),false);
 assert.equal(check("plot-check",{...receipt,content:"Test passed for plot-check"}),false);
});

test("hourly drawing plan pins a title to the selected ID even after the catalogue changes",async()=>{
 const t=Date.parse(raw.at),proof={events:[{action:"GALLERY_ARTWORK_HUNG",contains:"Quiet tree"}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null};
 const ctl=hourlyController({choose:async()=>({...answer,selected:{...answer.selected,completionProof:proof}})});
 const event=(id,sketch)=>({id,kind:"tool",action:"GALLERY_ARTWORK_HUNG",content:`Hung finished drawing #${sketch} on the gallery wall.`,created_at:new Date(t+id*1000).toISOString()});
 await ctl({...raw,sketchbook:{drawings:[{id:42,title:"Quiet tree",status:"finished"}]}},new Date(t));
 const changed={...raw,sketchbook:{drawings:[{id:4,title:"Quiet tree",status:"finished"}]}};
 assert.ok((await ctl({...changed,history:[event(5,4)]},new Date(t+6000))).pursuit);
 assert.equal((await ctl({...changed,history:[event(6,42)]},new Date(t+7000))).completed,true);
});
test("hourly creation receipt pins later milestones to a new page, not a same-title older one",async()=>{
 const t=Date.parse(raw.at),title="Quiet tree",proof={events:["SKETCH_STARTED","SKETCH_FINISHED","GALLERY_ARTWORK_HUNG"].map(action=>({action,contains:title})),minimumFullness:null,minimumCoins:null,maximumBagUsed:null};
 const closed=[],ctl=hourlyController({choose:async()=>({...answer,selected:{...answer.selected,completionProof:proof}}),onClose:e=>closed.push(e)});
 const context={...raw,sketchbook:{drawings:[{id:4,title,status:"finished"}]}};
 const event=(id,action,content,entities)=>({id,kind:"tool",action,content,entities,created_at:new Date(t+id*1000).toISOString()});
 await ctl(context,new Date(t));
 const start=event(5,"SKETCH_STARTED","Started sketch: Quiet tree. Paper #fff. Intention: study a tree",["sketch:42"]);
 const wrong=event(6,"SKETCH_FINISHED","Finished drawing #4"),right=event(7,"SKETCH_FINISHED","Finished drawing #42");
 const wrongHang=event(8,"GALLERY_ARTWORK_HUNG","Hung finished drawing #4 on the gallery wall.");
 const rightHang=event(9,"GALLERY_ARTWORK_HUNG","Hung finished drawing #42 on the gallery wall.");
 assert.ok((await ctl({...context,history:[start,wrong,right,wrongHang]},new Date(t+10000))).pursuit);
 assert.equal((await ctl({...context,history:[rightHang]},new Date(t+11000))).completed,true);
 assert.deepEqual(closed[0].evidenceIds,[5,7,9]);
});
test("typed plot, patch and item identities cannot match a different kind or prefix",()=>{
 const check=(action,contains,entities,content,extra={})=>matchesCompletionEvent({action,contains},{kind:"tool",action,entities,content},extra);
 assert.equal(check("WATER_PLOT_OK","plot:plot_01",["plot:plot_010"],"WATER_PLOT OK: Watered plot_010"),false);
 assert.equal(check("PICK_OK","item:blue",["object:tree_002","item:amber"],"PICK OK: amber from tree_002"),false);
 assert.equal(check("PICK_OK","object:tree_002",["object:tree_002","item:amber"],"PICK OK: amber from tree_002"),true);
 assert.equal(check("SELL_ITEM_OK","item:crop",["item:crop"],"SELL_ITEM OK: Sold 1 × Turnip for 3 coin(s); freed 1 bag slot(s)."),true);
});

// Minimal, non-private regression from the 29 Dec 10:09 archived planner response.
test("planner preserves a new plot_status proposal without confusing existing tools",async()=>{
 const {validatePlanForContext,pinReceipt}=await import("../src/decision/hourly-pursuit.mjs");
 const plan={...answer,selected:{...answer.selected,goal:"Save a private utility named plot_status at terminal_001 that uses the read-only garden data to report each plot's crop, stage, planted and watered state and readiness, then request review/test for that exact plot_status utility.",firstStep:"Travel to terminal_001 and save plot_status.",completionProof:{events:[{action:"CREATED_TOOL_OK",contains:"plot_status"},{action:"CREATED_TOOL_TEST_REQUESTED",contains:"plot_status"}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null}}};
 const context={utilities:{mode:"draft_only",existing:[]}};
 assert.throws(()=>validatePlan(plan,false,true),/completion proof/);
 const result=validatePlanForContext(plan,context,false);
 assert.match(result.goal,/plot-status/);
 assert.equal(result.completionProof.events[1].contains,"plot-status");
 assert.equal(plan.selected.completionProof.events[1].contains,"plot_status");
 assert.throws(()=>validatePlanForContext(plan,{utilities:{mode:"draft_only",existing:[{id:"plot-status"}]}},false),/completion proof/);
 const events=result.completionProof.events;
 const saved={action:"CREATED_TOOL_OK",kind:"tool",content:"Saved utility draft plot-status (revision 2)."};
 assert.equal(matchesCompletionEvent(events[0],saved,{}),true);
 assert.equal(matchesCompletionEvent(events[0],{...saved,content:"Saved utility draft plot-status-v2 (revision 2)."},{}),false);
 const pinned=pinReceipt(events,0,saved);
 const review={kind:"tool",action:"CREATED_TOOL_TEST_REQUESTED",content:"Test requested for plot-status (revision 3). Code execution is disabled; nothing ran or passed."};
 assert.equal(matchesCompletionEvent(pinned[1],review,{}),false);
 assert.equal(matchesCompletionEvent(pinned[1],{...review,content:review.content.replace("revision 3","revision 2")},{}),true);
 const legacy={...saved,content:"Saved utility draft plot-status."};
 assert.equal(matchesCompletionEvent(events[0],legacy,{}),true);
 assert.equal(matchesCompletionEvent(pinReceipt(events,0,legacy)[1],review,{}),false);
 assert.equal(matchesCompletionEvent(events[0],{...saved,content:"Registered plot-status"},{}),false);
 assert.equal(matchesCompletionEvent(events[0],{...saved,content:saved.content+" Test this revision before registering."},{}),true);
 assert.throws(()=>validatePlanForContext({...plan,selected:{...plan.selected,completionProof:{...plan.selected.completionProof,events:[plan.selected.completionProof.events[0],{action:"CREATED_TOOL_TEST_REQUESTED",contains:"different-tool"}]}}},context,false),/utility ID|completion proof/);
});

test("planner advertises goal limit and replay accepts stable website proof",async()=>{
 const {validatePlanForContext}=await import("../src/decision/hourly-pursuit.mjs");
 const context={websites:{stableGoals:true}};
 const proof={events:[{action:"WEBSITE_REVIEWED",contains:"website:pollinator-snapshot-reflection"}],minimumFullness:null,minimumCoins:null,maximumBagUsed:null};
 const plan={...answer,selected:{...answer.selected,completionProof:proof}};
 assert.match(plannerRequest(context).text.format.schema.properties.selected.properties.goal.description,/240/);
 for(const n of [239,240])assert.equal(validatePlanForContext({...plan,selected:{...plan.selected,goal:"a".repeat(n)}},context).goal.length,n);
 for(const n of [241,276])assert.throws(()=>validatePlanForContext({...plan,selected:{...plan.selected,goal:"a".repeat(n)}},context),/goal length/);
 assert.throws(()=>validatePlanForContext(plan,{websites:{stableGoals:false}}),/completion proof/);
});

test("actual store ID contributes to repeated information needs",async()=>{
 const {repeatedUtilityNeeds}=await import("../src/decision/hourly-pursuit.mjs");
 const at=raw.at;
 const event={kind:"tool",action:"INSPECT_OK",created_at:at,content:"INSPECT OK: store_001. General store."};
 assert.deepEqual(repeatedUtilityNeeds([event,event],at),[{need:"shop inspection",checks:2,distinctTargets:1,decision:"what to sell"}]);
});

// 29 Dec receipts 24930 (harvest), 24931 (eat), trace 31455 (empty plot).
test("adaptive pursuit presents historical harvest and current missing carrot without prescribing a replacement goal",async()=>{
 const {projectPursuitProgress,currentMilestoneCondition}=await import("../src/decision/hourly-pursuit.mjs");
 const proof={events:[{action:"HARVEST_CROP_OK",contains:"plot:plot_001"},{action:"SELL_ITEM_OK",contains:"item:carrot"}],minimumFullness:null,minimumCoins:5,maximumBagUsed:null};
 const state={garden:{inventory:[{kind:"trowel"}],plots:[{id:"plot_001",stage:"empty"}],coins:0}};
 const projection=projectPursuitProgress(proof,1,state);
 assert.deepEqual(projection.verifiedMilestones,{matched:1,required:2});
 assert.equal(projection.nextMilestone.condition,"Sale target is not in the current bag.");
 assert.equal(currentMilestoneCondition(proof.events[0],state),"The target plot is currently empty.");
 assert.equal(currentMilestoneCondition(proof.events[0],{garden:{plots:[]}}),undefined);
 assert.equal(projectPursuitProgress(proof,1,{garden:{inventory:[{kind:"carrot"}]}}).nextMilestone.condition,undefined);
 assert.equal(proof.events.length,2);
 assert.equal(proof.events[1].contains,"item:carrot");
});

test("replay retains partial receipts while counters are unmet and replaces the stale first step",async()=>{
 const start=Date.parse(raw.at);
 const proof={events:[{action:"HARVEST_CROP_OK",contains:"plot:plot_001"},{action:"SELL_ITEM_OK",contains:"item:carrot"}],minimumFullness:null,minimumCoins:5,maximumBagUsed:null};
 const selected={...answer.selected,goal:"Harvest and sell a carrot",firstStep:"Harvest the carrot",completionProof:proof};
 const run=hourlyController({choose:async()=>({...answer,selected})});
 const context={...raw,adaptivePursuitContext:true,history:[],garden:{inventory:[],plots:[{id:"plot_001",stage:"ready"}],coins:0}};
 await run(context,new Date(start));
 const harvest={id:24930,kind:"tool",action:"HARVEST_CROP_OK",content:"HARVEST_CROP OK: Harvested one carrot from plot_001",entities:["plot:plot_001","item:carrot"],created_at:new Date(start+1000).toISOString()};
 const ate={id:24931,kind:"tool",action:"EAT_OK",content:"Ate carrot.",created_at:new Date(start+2000).toISOString()};
 const next=await run({...context,history:[ate,harvest],garden:{inventory:[],plots:[{id:"plot_001",stage:"empty"}],coins:0}},new Date(start+3000));
 assert.equal(next.pursuit.goal,selected.goal);
 assert.notEqual(next.pursuit.firstStep,selected.firstStep);
 assert.equal(next.pursuit.verifiedMilestones.matched,1);
 assert.equal(next.pursuit.nextMilestone.condition,"Sale target is not in the current bag.");
 assert.equal(next.completed,undefined);
 const later=await run({...context,history:[],garden:{inventory:[{kind:"carrot"}],coins:0}},new Date(start+4000));
 assert.equal(later.pursuit.verifiedMilestones.matched,1);
 assert.equal(later.pursuit.nextMilestone.condition,undefined);
});

// In the busy planner case, the complete request includes the schema and
// instructions, not just state bytes. The byte proxy is not measured usage.
test("full browser planner request fits conservative wire budget without hiding current observations",()=>{
 const at="2026-12-29T10:09:00.000Z";
 const history=Array.from({length:9},(_,i)=>({id:i+1,kind:"tool",action:"INSPECT_OK",created_at:at,content:"INSPECT OK: plot_001. Empty bed."}));
 const objects=Array.from({length:40},(_,i)=>({id:"object_"+i,kind:"tree",x:i%16,y:1,label:"Tree "+i,note:"A long observation of the garden. ".repeat(12)}));
 const memories=Array.from({length:24},(_,i)=>({id:i,subject:"garden "+i,statement:"A useful remembered outcome. ".repeat(20),confidence:0.9,status:"established"}));
 const raw={at,history:[...history,...Array.from({length:71},(_,i)=>({id:i+10,kind:"tool",action:"INSPECT_OK",created_at:at,content:"Observed the garden. ".repeat(20)}))],projects:[],memories,objects,tools:["inspect"],menu:{tools:["inspect"]},documentsDisabled:true,utilities:{mode:"draft_only",existing:[]},websites:{stableGoals:true,browser:{remaining:3},existing:[]}};
 const ctx=planningContext(raw),request=plannerRequest(ctx,false);
 assert.ok(Buffer.byteLength(JSON.stringify(request))<=17800);
 assert.equal(ctx.knownObjects.length,40);
 assert.equal(ctx.recentOutcomeCounts.INSPECT_OK,80);
 assert.deepEqual(ctx.utilities.repeatedNeeds,[{need:"plot status",checks:9,distinctTargets:1,decision:"when to water or harvest"}]);
 assert.deepEqual(ctx.localMenu.tools,["inspect"]);
 assert.equal(ctx.websites.browser.remaining,3);
});

test("website publish/use requirements accept exact post-publish revision and reject unrelated releases",async()=>{
 const {validatePlanForContext,pinReceipt}=await import("../src/decision/hourly-pursuit.mjs");
 const slug="pollinator-snapshot-reflection",target="website:"+slug,release="a".repeat(40),other="b".repeat(40);
 const events=[{action:"WEBSITE_RELEASE_COMMITTED",contains:target},{action:"WEBSITE_OPENED",contains:target}];
 const plan={...answer,selected:{...answer.selected,goal:"Publish the reviewed site and open it",completionProof:{events,minimumFullness:null,minimumCoins:null,maximumBagUsed:null}}};
 const context={websites:{stableGoals:true,browser:{remaining:6},existing:[{id:slug,stage:"reviewed"}]}};
 const selected=validatePlanForContext(plan,context);
 const use={kind:"tool",action:"WEBSITE_OPENED",content:"Website browser WEBSITE_OPENED release proof "+"1".repeat(24)+".",websiteReceipt:{slug,revision:release,firstDraft:false}};
 assert.equal(matchesCompletionEvent(selected.completionProof.events[1],use,{}),false);
 const publish={kind:"tool",action:"WEBSITE_RELEASE_COMMITTED",content:"Website milestone WEBSITE_RELEASE_COMMITTED proof "+"2".repeat(24)+".",websiteReceipt:{slug,revision:release,firstDraft:false}};
 const pinned=pinReceipt(selected.completionProof.events,0,publish);
 assert.equal(matchesCompletionEvent(pinned[1],use,{}),true);
 assert.equal(matchesCompletionEvent(pinned[1],{...use,websiteReceipt:{...use.websiteReceipt,revision:other}},{}),false);
 assert.equal(matchesCompletionEvent(pinned[1],{...use,websiteReceipt:{...use.websiteReceipt,slug:"another-site"}},{}),false);
 assert.equal(matchesCompletionEvent(pinned[1],{...use,websiteReceipt:undefined},{}),false);
 assert.throws(()=>validatePlanForContext({...plan,selected:{...plan.selected,completionProof:{...plan.selected.completionProof,events:[events[1]]}}},context));
 assert.throws(()=>validatePlanForContext({...plan,selected:{...plan.selected,completionProof:{...plan.selected.completionProof,events:[events[0],{...events[1],websiteRevision:release}]}}},context));
});
