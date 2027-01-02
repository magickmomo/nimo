import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {tick}=await loadWorldWorker();
const {genericActionNames,genericQueueTool,genericLocalOffers,genericAvailability,unpackGenericChoice}=await importTypeScript(new URL("../src/decision/generic-actions.ts",import.meta.url));
const {integratedQueueTail}=await importTypeScript(new URL("../src/decision/integrated-queue.ts",import.meta.url));
const remember={now:{action:"remember",text:"Observation",intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null};
const physical=(choice,next=[])=>({...remember,now:{choice,goal:null,intentDisposition:"keep"},next});
function fixture(t,overrides={}){
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  sqlite.exec("UPDATE world_settings SET hunger_rate=0; UPDATE world_position SET x=10,y=4; UPDATE vending_state SET coins=20; UPDATE world SET state=json_set(state,'$.emotions.hunger',0.1)");
  for(let i=0;i<7;i++)sqlite.exec("INSERT INTO wildflower_patches(id,x,y,blooms,planted_at) VALUES('wildflowers_fixture_"+i+"',"+i+",0,3,0)");
  assert.equal(sqlite.prepare("SELECT count(*) n FROM wildflower_patches").get().n,12);
  const env={DB,OPENAI_API_KEY:"offline",ACTION_SEQUENCES:"true",INTEGRATED_ACTION_QUEUE:"true",
    INTENTION_PROGRESS:"true",EVIDENCE_IDS_IN_CONTEXT:"true",STRUCTURED_THINKING:"true",
    REFLECTION_COMMITMENTS:"true",COMPACT_CONTEXT:"true",WORLD_PROMPT_CACHE_PILOT:"true",
    LEAN_WORLD_PROMPT:"true",COMPACT_SPATIAL_CONTEXT:"true",
    WORLD_EDITING_ENABLED:"true",REST_ACTION_ENABLED:"false",DOCUMENT_ACTIONS_ENABLED:"false",
    BOUNDED_GOALS:"true",WEBSITE_PROJECTS_ENABLED:"true",CREATED_TOOLS_DRY_RUN:"true",...overrides};
  const requests=[];let response=remember;
  t.mock.method(globalThis,"fetch",async(_url,req)=>{
    requests.push(JSON.parse(req.body));
    return Response.json({output:[{type:"function_call",name:"decide_turn",arguments:JSON.stringify(response)}],
      usage:{input_tokens:5000,output_tokens:60,input_tokens_details:{cached_tokens:3000}}});
  });
  return {env,sqlite,requests,setResponse:r=>response=r};
}
const offers=request=>JSON.parse(request.input[2].content).availability.availableHere;
const option=(request,action,kind)=>offers(request).find(a=>a.action===action&&(!kind||a.kind===kind));
const travelMap=offer=>Object.fromEntries(offer.target.split(" ").map(entry=>entry.split("=")));
const choices=request=>request.tools[0].parameters.properties.now.anyOf.flatMap(v=>v.properties.choice?.anyOf??[]);
test("same generic schema and cached prefix at shop, flower patch, and new location; actual purchase and relocation persist",async t=>{
  const {env,sqlite,requests,setResponse}=fixture(t);
  setResponse(physical({action:"buy",target:"trowel"}));
  assert.match((await tick(env,true)).toolOutcome,/Bought a garden trowel/);
  assert.deepEqual([...option(requests[0],"buy").target].sort(),["plant_pot","trowel"]);
  assert.equal(option(requests[0],"edit_world"),undefined);
  sqlite.exec("UPDATE world_position SET x=13,y=11");
  setResponse(physical({action:"edit_world",kind:"wildflower_patch",target:"wildflowers_001",destination:"north"}));
  assert.match((await tick(env,true)).toolOutcome,/Moved wildflowers_001/);
  assert.equal(option(requests[1],"edit_world","wildflower_patch").target,"wildflowers_001");
  assert.ok(option(requests[1],"edit_world","wildflower_patch").destination.includes("north"));
  setResponse(remember);
  assert.equal((await tick(env,true)).status,"ok");
  // ALL tool definitions (not a filtered sub-schema) are identical.
  assert.deepEqual(requests[0].tools,requests[1].tools);
  assert.deepEqual(requests[1].tools,requests[2].tools);
  assert.deepEqual(requests[0].input[0],requests[2].input[0]);
  assert.deepEqual(requests[0].input[0].content[0].prompt_cache_breakpoint,{mode:"explicit",ttl:"30m"});
  assert.deepEqual(requests[0].prompt_cache_options,{mode:"explicit"});
  assert.equal(JSON.stringify(requests[0].tools).includes("wildflowers_001"),false);
  assert.equal(JSON.stringify(requests[0].tools).includes("trowel"),false);
  const patch=sqlite.prepare("SELECT x,y FROM wildflower_patches WHERE id='wildflowers_001'").get();
  assert.deepEqual([patch.x,patch.y],[13,10]);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM garden_inventory WHERE kind='trowel'").get().n,1);
  assert.ok(choices(requests[0]).some(v=>v.properties.action.enum.includes("collect")));
  assert.ok(choices(requests[0]).some(v=>v.properties.action.enum.includes("sketch")));
  assert.equal(choices(requests[0]).some(v=>v.properties.action.enum.includes("pick_fruit")),false);
  sqlite.exec("UPDATE world_position SET x=11,y=9; INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',2); UPDATE garden_plots SET planted_at=1,watered_at=NULL WHERE id='plot_002'");
  setResponse(physical({action:"water",target:"plot_002"}));
  assert.match((await tick(env,true)).toolOutcome,/water/i);
  assert.ok(sqlite.prepare("SELECT watered_at FROM garden_plots WHERE id='plot_002'").get().watered_at);
  assert.equal(sqlite.prepare("SELECT water_units FROM garden_inventory WHERE kind='watering_can'").get().water_units,1);
  sqlite.exec("UPDATE world_position SET x=2,y=8");
  setResponse(physical({action:"collect",kind:"flowers",target:"wildflowers_002"}));
  assert.match((await tick(env,true)).toolOutcome,/flower/i);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM wildflower_inventory WHERE kind='wildflower'").get().n,1);
  assert.deepEqual(requests[0].tools,requests[3].tools);
  assert.deepEqual(requests[0].tools,requests[4].tools);
  assert.equal(requests.length,5);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM wildflower_patches").get().n,12);
});
test("eat is absent without food and reappears only for current edible inventory; recovery removes it too",()=>{
  const base={tools:["travel_to","eat_item"],inspectDirections:[],noteObjectIds:[],pickTreeIds:[],heldFruit:[],
    edibleItems:[],vendingItemIds:[],gardenPlotIds:[],gardenTools:[],saleItems:[],projectIds:[],sketchIds:[],
    inspectArtworkIds:[],flowerPatchIds:[],flowerPlantDirections:[],heldFlowerKinds:[],restAtNook:false,
    restDisabled:true,documentsDisabled:true};
  const stocked={...base,edibleItems:["amber"],heldFruit:["amber"]};
  const emptyOffer=genericAvailability(base).availableHere;
  const fullOffer=genericAvailability(stocked).availableHere;
  assert.equal(emptyOffer.some(a=>a.action==="eat"),false);
  assert.equal(fullOffer.find(a=>a.action==="eat").target,"amber");
  const opts={websites:false,utilities:false,utilityExecution:false};
  const emptyRecovery=genericQueueTool(base,[],opts,true).parameters.properties.now.anyOf.flatMap(v=>v.properties.choice?.anyOf??[]);
  const fullRecovery=genericQueueTool(stocked,[],opts,true).parameters.properties.now.anyOf.flatMap(v=>v.properties.choice?.anyOf??[]);
  assert.equal(emptyRecovery.some(v=>v.properties.action.enum.includes("eat")),false);
  assert.deepEqual(fullRecovery.find(v=>v.properties.action.enum.includes("eat")).properties.target.enum,["amber"]);
  const stableEmpty=genericQueueTool(base,[],opts,false);
  const stableFull=genericQueueTool(stocked,[],opts,false);
  assert.deepEqual(stableEmpty,stableFull);
  assert.ok(stableFull.parameters.properties.now.anyOf.flatMap(v=>v.properties.choice?.anyOf??[])
    .some(v=>v.properties.action.enum.includes("eat")));
});
test("stale or unavailable generic choice cannot purchase, edit or travel; recovery is constrained",async t=>{
  const {env,sqlite,requests,setResponse}=fixture(t);
  setResponse(physical({action:"edit_world",kind:"wildflower_patch",target:"wildflowers_001",destination:"north"}));
  assert.equal((await tick(env,true)).status,"model_error");
  const original=sqlite.prepare("SELECT x,y FROM wildflower_patches WHERE id='wildflowers_001'").get();
  assert.deepEqual([original.x,original.y],[13,11]);
  setResponse(physical({action:"buy",target:"nonexistent"}));
  assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(sqlite.prepare("SELECT coins FROM vending_state").get().coins,20);
  assert.equal(choices(requests[1]).some(v=>v.properties.action.enum.includes("edit_world")),false);
  setResponse(physical({action:"travel",kind:"object",target:"nonexistent"}));
  assert.equal((await tick(env,true)).status,"model_error");
  assert.deepEqual(Object.values(sqlite.prepare("SELECT x,y FROM world_position").get()),[10,4]);
});
test("travel's numbered offer resolves to a real reachable destination; invalid refs cannot move Nimo",async t=>{
  const {env,sqlite,requests,setResponse}=fixture(t);
  await tick(env,true);
  const offer=option(requests[0],"travel","object");
  assert.ok(offer&&Object.values(travelMap(offer)).includes("well_001"));
  const target=Number(Object.keys(travelMap(offer)).find(ref=>travelMap(offer)[ref]==="well_001"));
  const variants=choices(requests[0]).filter(v=>v.properties.kind?.enum?.includes("object"));
  assert.equal(variants.length,1);
  assert.deepEqual(variants[0].properties.action.enum,["travel"]);
  assert.equal(variants[0].properties.target.type,"integer");
  assert.equal(variants[0].properties.target.enum,undefined);
  setResponse(physical({action:"travel",kind:"object",target:Object.keys(travelMap(offer)).length+1}));
  assert.equal((await tick(env,true)).status,"model_error");
  assert.deepEqual(Object.values(sqlite.prepare("SELECT x,y FROM world_position").get()),[10,4]);
  setResponse(physical({action:"travel",kind:"object",target}));
  const result=await tick(env,true);
  assert.equal(result.status,"ok");
  const recovery=choices(requests[2]).find(v=>v.properties.kind?.enum?.includes("object"));
  assert.deepEqual(recovery.properties.target.enum,Object.keys(travelMap(option(requests[2],"travel","object"))).map(Number));
  assert.notDeepEqual(Object.values(sqlite.prepare("SELECT x,y FROM world_position").get()),[10,4]);
  assert.match(result.toolOutcome,/well_001|well/i);
});
test("action aliases translate to persistent executor IDs including generic queue follow-ups",()=>{
  const decode=(c,next=[],ids=["well_001","tree_001"])=>JSON.parse(unpackGenericChoice(JSON.stringify(physical(c,next)),{tools:["travel_to_object"],travelObjectIds:ids}));
  assert.deepEqual(decode({action:"collect",kind:"fruit",target:"tree_001"}).now,{action:"pick_fruit",treeId:"tree_001",goal:null,intentDisposition:"keep"});
  assert.deepEqual(decode({action:"discard",kind:"garden_item",target:"flower_seed"}).now,{action:"discard_wildflower",kind:"flower_seed",goal:null,intentDisposition:"keep"});
  assert.deepEqual(decode({action:"inspect",kind:"artwork",target:7}).now,{action:"inspect_artwork",sketchId:7,goal:null,intentDisposition:"keep"});
  assert.deepEqual(decode({action:"sketch",operation:"paper",target:7,paper:"#abcdef"}).now,{action:"set_sketch_paper",sketchId:7,paper:"#abcdef",goal:null,intentDisposition:"keep"});
  assert.deepEqual(decode({action:"project",operation:"update",target:2,status:"active",nextStep:"Test",progressNote:"Progress"}).now,{action:"update_project",projectId:2,status:"active",nextStep:"Test",progressNote:"Progress",goal:null,intentDisposition:"keep"});
  assert.deepEqual(decode({action:"sell",operation:"quote",target:"tomato"}).now,{action:"sell_item",item:"tomato",goal:null,intentDisposition:"keep"});
  assert.deepEqual(decode({action:"travel",kind:"object",target:1},[
    {action:"fill",target:"watering_can"},{action:"water",target:"plot_001"}
  ]).next,[{action:"fill_can",target:"well_001",seed:null},{action:"water_plot",target:"plot_001",seed:null}]);
  assert.deepEqual(decode({action:"travel",kind:"object",target:1},[{action:"travel",kind:"object",target:2}]),{
    ...physical({}),now:{action:"travel_to_object",objectId:"well_001",goal:null,intentDisposition:"keep"},
    next:[{action:"travel_to_object",target:"tree_001",seed:null}]
  });
  assert.equal(decode({action:"travel",kind:"object",target:1},[],["tree_001"]).now.objectId,"tree_001");
  for(const invalid of [0,-1,3,1.5,"1","well_001",null])assert.throws(()=>decode({action:"travel",kind:"object",target:invalid}));
  assert.throws(()=>decode({action:"travel",kind:"object",target:1},[],[]));
  assert.deepEqual(decode({action:"travel",kind:"object",target:1},[{action:"travel",kind:"object",target:3}]).next,[null]);
  assert.deepEqual(decode({action:"collect",kind:"equipment",target:"watering_can"}).now,{action:"take_can",goal:null,intentDisposition:"keep"});
  assert.throws(()=>decode({action:"collect",kind:"fruit",treeId:"tree_001"}));
  assert.throws(()=>decode({action:"collect",kind:"equipment",target:"trowel"}));
  assert.throws(()=>decode({action:"pick_fruit",treeId:"tree_001"}));
  assert.throws(()=>unpackGenericChoice(JSON.stringify({...remember,now:{action:"buy_item",itemId:"trowel"}})));
  assert.deepEqual(genericActionNames(["buy_item","pick_fruit","pick_flowers","take_can","discard_fruit","discard_wildflower"]),["buy","collect","discard"]);
  const bad=decode({action:"travel",kind:"object",target:1},[{action:"fill",target:"trowel"}]);
  assert.equal(integratedQueueTail({toolCall:{name:"travel_to_object",objectId:"well_001"},goal:null},bad.next).sequenceTailDropped,"plan_step_invalid");
});
test("settings and the integrated actor share the generic vocabulary with or without caching",async t=>{
  const {env,requests}=fixture(t,{WORLD_INTERNAL_SECRET:"fixture-secret"});
  const {default:worker}=await loadWorldWorker();
  for(const cache of ["true","false"]){
    env.WORLD_PROMPT_CACHE_PILOT=cache;
    assert.equal((await tick(env,true)).status,"ok");
    const request=requests.at(-1);
    const context=Array.isArray(request.input)?JSON.parse(request.input[2].content):JSON.parse(request.input.split("\n\n")[1]);
    assert.ok(context.availability.availableHere.some(v=>v.action==="buy"));
    assert.ok(choices(request).some(v=>v.properties.action.enum.includes("buy")));
    assert.doesNotMatch(JSON.stringify(choices(request)),/"buy_item"|"pick_fruit"|"pick_flowers"/);
    assert.match(Array.isArray(request.input)?request.input[0].content[0].text:request.input,/Use the action vocabulary/);
    const response=await worker.fetch(new Request("https://world.local/snapshot/owner",{headers:{Authorization:"Bearer fixture-secret"}}),env,{waitUntil(){}});
    assert.equal(response.status,200);
    const {availableTools}=await response.json();
    for(const verb of ["buy","collect","travel","edit_world","plant","eat","sketch"])assert.ok(availableTools.includes(verb),verb);
    assert.equal(availableTools.length,new Set(availableTools).size);
    for(const old of ["buy_item","pick_fruit","pick_flowers","travel_to","edit_wildflower_patch","plant_seed","eat_item","start_sketch"])assert.ok(!availableTools.includes(old),old);
  }
});

test("terminal and changing sketch, item and project targets do not change the cached catalogue",()=>{
  const base={tools:["travel_to"],inspectDirections:[],noteObjectIds:[],pickTreeIds:[],heldFruit:[],vendingItemIds:[],
    gardenPlotIds:[],gardenTools:[],saleItems:[],projectIds:[],sketchIds:[],inspectArtworkIds:[],flowerPatchIds:[],
    flowerPlantDirections:[],heldFlowerKinds:[],restAtNook:false,restDisabled:true,documentsDisabled:true,
    worldEditing:{patchCount:12,patchLimit:12},travelObjectIds:["store_001"]};
  const local={...base,tools:["travel_to","travel_to_object","manage_website","manage_tool","draw_strokes","update_project","sell_item","eat_item"],
    websiteProjects:true,websiteCard:{},createdTools:[{id:"draft",reviewRequested:false}],utilityDryRun:true,
    sketchIds:[48],projectIds:[22],saleItems:["carrot"],edibleItems:["amber"],travelObjectIds:["well_001","tree_004"]};
  const opts={websites:true,utilities:true,utilityExecution:false};
  assert.deepEqual(JSON.parse(JSON.stringify(genericQueueTool(base,[],opts))),JSON.parse(JSON.stringify(genericQueueTool(local,[],opts))));
  const offers=genericLocalOffers(local);
  assert.deepEqual(offers.find(o=>o.action==="travel"&&o.kind==="object").target,"1=well_001 2=tree_004");
  assert.ok(offers.some(o=>o.action==="sketch"&&o.operation==="draw"&&o.target===48));
  assert.ok(offers.some(o=>o.action==="project"&&o.operation==="update"&&o.target===22));
  assert.ok(offers.some(o=>o.action==="manage_tool"&&o.operation.includes("test")));
  assert.ok(!offers.some(o=>o.action==="manage_tool"&&o.operation.includes("register")));
  assert.ok(!offers.some(o=>o.action==="manage_website"&&o.operation.includes("publish")));
});
