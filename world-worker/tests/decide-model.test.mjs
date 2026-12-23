import assert from "node:assert/strict";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";

test("decision boundary sends exactly the captured request and keeps visitor replies tool-free",async t=>{
  const {outputFiles}=await build({
    stdin:{resolveDir:fileURLToPath(new URL("../src",import.meta.url)),contents:`
      export {decide} from "./decision/decide";
      export {buildActionMenu} from "./action-menu";
      export {modelPerception} from "../../shared/world-model/world-map";
      export {INITIAL_STATE} from "../../shared/world-model/world";
    `},bundle:true,write:false,format:"esm",platform:"node"
  });
  const {decide,buildActionMenu,modelPerception,INITIAL_STATE}=await import(
    "data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64")
  );
  const payloads=[];
  const responses=[
    {type:"function_call",name:"travel_to",arguments:'{"x":6,"y":5,"goal":null,"intentDisposition":"keep"}'},
    {type:"function_call",name:"reply",arguments:'{"text":"Hello from the garden.","replyIntent":null,"intentDisposition":"keep"}'},
  ];
  const fetchStub=t.mock.method(globalThis,"fetch",async (url,init)=>{
    assert.equal(url,"https://api.openai.com/v1/responses");
    assert.equal(init.method,"POST");
    payloads.push(JSON.parse(init.body));
    return Response.json({output:[responses.shift()],usage:{input_tokens:12,output_tokens:4}});
  });
  const db={prepare(){assert.fail("No database queries expected for these fixtures");}};
  const env={DB:db,OPENAI_API_KEY:"local-fixture",COMPACT_CONTEXT:"true"};
  const perception=modelPerception({x:4,y:4},16);
  const priority={mode:"normal",blockedInspectIds:[],blockedNoteIds:[]};
  const context={
    state:INITIAL_STATE,history:[],workspace:[],perception,memory:{seen:[],visited:[],inspected:[]},
    objects:[],pendingMessage:null,priority,menu:buildActionMenu(priority,perception.directions,[],[]),
    food:{inventory:[],capacity:9,trees:[]},rate:1/60,vending:{machineId:"vending_001",inspected:false,coins:0,items:[]},
    garden:{inventory:[],inventoryUsed:0,capacity:9,plots:[]},knownObjectIds:[],longTermMemories:[],
    projects:[],creatorRequests:[],sketchbook:{owned:false,active:null,drawings:[]},
    oracleHistory:[],oracleEncounter:{withinReach:false,invitation:null,status:"unavailable",remainingToday:3},
  };
  const captured=[];
  const usage=[];
  const callbacks={onUsage:value=>usage.push(value),onRequest:value=>captured.push(value)};
  const travel=await decide(env,context,callbacks);
  assert.equal(travel.action,"ACT");
  assert.deepEqual(travel.toolCall,{name:"travel_to",x:6,y:5});
  assert.ok(payloads[0].tools.some(tool=>tool.name==="travel_to"));
  const visitor={id:3,created_at:"2026-12-05T12:00:00Z",content:"Hello, Nimo!"};
  const reply=await decide(env,{...context,pendingMessage:visitor,menu:buildActionMenu(priority,[],[],[],true)},callbacks);
  assert.equal(reply.action,"REPLY");
  assert.equal(reply.monologue,"Hello from the garden.");
  assert.equal(reply.toolCall,null);
  assert.deepEqual(payloads[1].tools.map(tool=>tool.name),["reply"]);
  assert.match(payloads[1].input,/Hello, Nimo!/);
  assert.deepEqual(payloads,captured);
  assert.equal(fetchStub.mock.callCount(),2);
  assert.deepEqual(usage,[{input_tokens:12,cached_input_tokens:0,output_tokens:4,reasoning_tokens:0},{input_tokens:12,cached_input_tokens:0,output_tokens:4,reasoning_tokens:0}]);
  assert.ok(payloads.every(payload=>!JSON.stringify(payload).includes("local-fixture")));
});

test("shop asks how many after a duplicate offer, then sells only the chosen copies",async t=>{
  const {isolatedWorld,loadWorldWorker}=await import("../scripts/isolated-world.mjs");
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  sqlite.exec(`
    UPDATE world_position SET x=11,y=5;
    INSERT INTO garden_inventory(kind) VALUES('crop');
    INSERT INTO wildflower_inventory(kind) VALUES ('wildflower'),('wildflower'),('wildflower'),
      ('wildflower'),('wildflower'),('wildflower'),('wildflower'),('wildflower');
  `);
  const payloads=[];
  const choices=[["sell_item",{item:"wildflower"}],["confirm_sale",{quantity:3}],["sell_item",{item:"crop"}]];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    payloads.push(JSON.parse(init.body));
    const [name,args]=choices.shift();
    if(name==="confirm_sale")return Response.json({output:[{type:"function_call",name:"resolve_action",arguments:JSON.stringify({choice:String(args.quantity)})}]});
    return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({
      ...args,goal:null,intentDisposition:"keep",
    })}]});
  });
  const env={DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true"};
  const countFlowers=()=>sqlite.prepare("SELECT count(*) n FROM wildflower_inventory").get().n;
  const coins=()=>sqlite.prepare("SELECT coins FROM vending_state WHERE id=1").get().coins;
  const turn=await tick(env,true);
  assert.equal(turn.status,"ok");
  assert.match(turn.toolOutcome,/How many to sell \(1–8\), or cancel.*Nothing sold yet/);
  assert.equal(countFlowers(),8);
  assert.equal(coins(),0);
  const context=JSON.parse(payloads[0].input.split("\n\n")[1]);
  assert.ok(context.availableActions.includes("sell_item"));
  assert.deepEqual(context.capabilityCatalogue.find(row=>row[0]==="sell_item"),
    ["sell_item","Shop (coins each): crop ×1 at 3; wildflower ×8 at 1"]);
  assert.deepEqual(payloads[0].tools.find(tool=>tool.name==="sell_item").parameters.properties.item.enum,["crop","wildflower"]);
  assert.ok(!payloads[0].tools.some(tool=>tool.name==="confirm_sale"));
  assert.equal(sqlite.prepare("SELECT count(*) n FROM garden_transactions").get().n,0);

  assert.match((await tick(env,true)).toolOutcome,/Sold 3 × picked wildflower/);
  const nextPayload=payloads[1];
  const nextContext=JSON.parse(nextPayload.input.split("\n")[1]);
  assert.match(nextContext.question,/How many wildflower/);
  assert.deepEqual(nextPayload.tools.map(tool=>tool.name),["resolve_action"]);
  assert.deepEqual(nextPayload.tools[0].parameters.properties.choice.enum,["1","2","3","4","5","6","7","8","cancel"]);
  assert.ok(JSON.stringify(nextPayload).length<2000,"quantity selection uses a small modal request");
  assert.equal(coins(),3);
  assert.equal(countFlowers(),5);
  assert.match((await tick(env,true)).toolOutcome,/Sold 1 × turnip/);
  assert.ok(!payloads[2].tools.some(tool=>tool.name==="confirm_sale"));
  const afterSale=JSON.parse(payloads[2].input.split("\n\n")[1]);
  assert.deepEqual(afterSale.capabilityCatalogue.find(row=>row[0]==="sell_item"),
    ["sell_item","Shop (coins each): crop ×1 at 3; wildflower ×5 at 1"]);
  assert.equal(coins(),6);
  assert.equal(countFlowers(),5);
  assert.equal(payloads.length,3);
});

test("an externally displaced Nimo has the quote cancelled explicitly without a model call",async t=>{
  const {isolatedWorld,loadWorldWorker}=await import("../scripts/isolated-world.mjs");
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  sqlite.exec(`UPDATE world_position SET x=11,y=5;
    INSERT INTO wildflower_inventory(kind) VALUES ('wildflower'),('wildflower');`);
  const requests=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    requests.push(JSON.parse(init.body));
    return Response.json({output:[requests.length===1?
      {type:"function_call",name:"sell_item",arguments:'{"item":"wildflower","goal":null,"intentDisposition":"keep"}'}:
      {type:"function_call",name:"remember",arguments:'{"text":"Looking around.","intentDisposition":"keep"}'}]});
  });
  const env={DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true"};
  await tick(env,true);
  sqlite.exec("UPDATE world_position SET x=0,y=0");
  assert.match((await tick(env,true)).toolOutcome,/Sale cancelled because the quote is no longer available/);
  assert.equal(requests.length,1);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='SELL_CANCELLED'").get().n,1);
  assert.equal(sqlite.prepare("SELECT coins FROM vending_state WHERE id=1").get().coins,0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM wildflower_inventory").get().n,2);
  assert.equal(sqlite.prepare("SELECT json_extract(state,'$.saleQuote') AS quote FROM world").get().quote,null);
});

test("a real turn beside the red tree does not offer it as a travel destination",async t=>{
  const {isolatedWorld,loadWorldWorker}=await import("../scripts/isolated-world.mjs");
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  sqlite.exec("UPDATE world_position SET x=7,y=5");
  let payload;
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    payload=JSON.parse(init.body);
    return Response.json({output:[{type:"function_call",name:"remember",arguments:'{"text":"Looking around.","intentDisposition":"keep"}'}]});
  });
  const turn=await tick({DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true"},true);
  assert.equal(turn.status,"ok");
  const context=JSON.parse(payload.input.split("\n\n")[1]);
  assert.ok(context.perception.directions.some(d=>d.objectId==="tree_003"&&d.canInspect));
  const targets=payload.tools.find(tool=>tool.name==="travel_to_object").parameters.properties.objectId.enum;
  assert.ok(!targets.includes("tree_003"));
  assert.ok(targets.includes("store_001"));
  assert.ok(payload.tools.some(tool=>tool.name==="travel_to"));
});

test("critical fullness raises decision priority without taking away sketching or requiring an extra call",async t=>{
  const {isolatedWorld,loadWorldWorker}=await import("../scripts/isolated-world.mjs");
  const {tick}=await loadWorldWorker();
  const payloads=[];
  const fetchStub=t.mock.method(globalThis,"fetch",async (_url,init)=>{
    payloads.push(JSON.parse(init.body));
    return Response.json({output:[{type:"function_call",name:"draw_strokes",arguments:JSON.stringify({
      sketchId:1,strokes:[{points:[[0,0],[8,8]],color:"#ffffff",width:2}],goal:null,intentDisposition:"keep",
    })}]});
  });
  for(const [hunger, expected] of [[1,"high"],[0.98,"high"],[0.8,"normal"]]){
    const {DB,sqlite}=isolatedWorld();
    const goal="Develop the open-ground sketch";
    const progress={since:0,lastTransition:null,attempts:Array.from({length:5},(_,i)=>({
      action:"draw_strokes",status:"observed",eventId:null,outcome:"Added three pencil strokes.",tick:i,intentionSince:0,
    }))};
    sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.hunger',?,'$.currentGoal',?,'$.intentionProgress',json(?)) WHERE id=1").run(hunger,goal,JSON.stringify(progress));
    sqlite.exec(`INSERT INTO nimo_sketchbook(id,purchase_key,owned_at) VALUES(1,'test','2026-12-05');
      INSERT INTO nimo_sketches(title,intention,status) VALUES('Open ground','Study empty space','drawing');`);
    const turn=await tick({DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",INTENTION_PROGRESS:"true"},true);
    assert.equal(turn.status,"ok");
    const [instructions,body]=payloads.at(-1).input.split("\n\n");
    const context=JSON.parse(body);
    assert.equal(context.priorityMode,expected);
    assert.equal(context.criticalNeed,expected==="high"?"fullness":undefined);
    assert.equal(context.currentIntention,goal);
    assert.equal(context.intentionProgress.attempts.length,expected==="high"?2:5);
    assert.equal(context.intentionProgress.progressSignals.observed,5);
    assert.equal(instructions.includes("Reconsider whether to continue or pause"),expected==="high");
    assert.deepEqual(sqlite.prepare("SELECT stroke_count FROM nimo_sketches WHERE id=1").get().stroke_count,1);
  }
  assert.deepEqual(payloads[0].tools,payloads[2].tools);
  assert.equal(fetchStub.mock.callCount(),3);
});

test("harvesting with a full bag explains the blocker and leaves the crop ready",async t=>{
  const {isolatedWorld,loadWorldWorker}=await import("../scripts/isolated-world.mjs");
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  sqlite.exec(`
    UPDATE world_position SET x=10,y=9;
    UPDATE garden_plots SET planted_at=1,watered_at=2 WHERE id='plot_001';
    INSERT INTO garden_inventory(kind) VALUES('watering_can');
    INSERT INTO world_food_inventory(fruit) VALUES('amber');
    INSERT INTO wildflower_inventory(kind) VALUES
      ('wildflower'),('wildflower'),('wildflower'),('wildflower'),
      ('wildflower'),('wildflower'),('wildflower');
  `);
  const payloads=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    payloads.push(JSON.parse(init.body));
    return Response.json({output:[{type:"function_call",name:"harvest_crop",arguments:JSON.stringify({
      plotId:"plot_001",goal:null,intentDisposition:"keep",
    })}]});
  });
  const env={DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",INTENTION_PROGRESS:"true"};
  assert.equal((await tick(env,true)).status,"ok");
  const first=JSON.parse(payloads[0].input.split("\n\n")[1]);
  assert.equal(first.garden.inventoryUsed,9);
  assert.ok(payloads[0].tools.find(tool=>tool.name==="harvest_crop")?.parameters.properties.plotId.enum.includes("plot_001"));
  const plot=()=>sqlite.prepare("SELECT planted_at,watered_at FROM garden_plots WHERE id='plot_001'").get();
  const produce=()=>sqlite.prepare("SELECT count(*) AS n FROM garden_inventory WHERE kind='crop'").get().n;
  assert.equal(plot().watered_at,2);
  assert.equal(produce(),0);
  assert.ok(sqlite.prepare("SELECT 1 FROM events WHERE content LIKE '%Bag already full. Free a slot to harvest.%'").get());
  sqlite.exec("DELETE FROM wildflower_inventory WHERE id=(SELECT min(id) FROM wildflower_inventory)");
  assert.equal((await tick(env,true)).status,"ok");
  const next=JSON.parse(payloads[1].input.split("\n\n")[1]);
  assert.equal(next.garden.inventoryUsed,8);
  assert.ok(next.recentExperiences.some(event=>event.content.includes("Bag already full. Free a slot to harvest.")));
  assert.equal(plot().watered_at,null);
  assert.equal(produce(),1);
});

test("planting offers a safe attempt without seeds, then uses the selected seed when held",async t=>{
  const {isolatedWorld,loadWorldWorker}=await import("../scripts/isolated-world.mjs");
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  sqlite.exec("UPDATE world_position SET x=10,y=9");
  const payloads=[];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    payloads.push(JSON.parse(init.body));
    return Response.json({output:[{type:"function_call",name:"plant_seed",arguments:JSON.stringify({
      plotId:"plot_001",...(payloads.length===2?{seed:"carrot_seeds"}:{}),goal:null,intentDisposition:"keep",
    })}]});
  });
  const env={DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true",INTENTION_PROGRESS:"true"};
  const getTool=i=>payloads[i].tools.find(tool=>tool.name==="plant_seed");
  const plot=()=>sqlite.prepare("SELECT planted_at,watered_at,crop FROM garden_plots WHERE id='plot_001'").get();
  assert.equal((await tick(env,true)).status,"ok");
  assert.ok(getTool(0)?.parameters.properties.plotId.enum.includes("plot_001"));
  assert.equal(getTool(0).parameters.properties.seed,undefined);
  assert.equal(plot().planted_at,null);
  assert.ok(sqlite.prepare("SELECT 1 FROM events WHERE content LIKE '%You need seeds in your bag to plant.%'").get());
  sqlite.exec("INSERT INTO garden_inventory(kind) VALUES('carrot_seeds')");
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(getTool(1).parameters.properties.seed,undefined);
  const next=JSON.parse(payloads[1].input.split("\n\n")[1]);
  assert.ok(next.recentExperiences.some(event=>event.content.includes("You need seeds in your bag to plant.")));
  assert.ok(plot().planted_at>0);
  assert.equal(plot().watered_at,null);
  assert.equal(plot().crop,"carrot");
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM garden_inventory WHERE kind='carrot_seeds'").get().n,0);
});

test("the shop offers explicit Cancel only for a pending sale and cancels without changing the bag or coins",async t=>{
  const {isolatedWorld,loadWorldWorker}=await import("../scripts/isolated-world.mjs");
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  sqlite.exec(`UPDATE world_position SET x=11,y=5;
    INSERT INTO garden_inventory(kind) VALUES('crop'),('crop'),('crop');`);
  const requests=[];
  const actions=[["sell_item",{item:"crop"}],["cancel_sale",{}],["confirm_sale",{quantity:1}]];
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    requests.push(JSON.parse(init.body));
    const [name,args]=actions.shift();
    if(name==="cancel_sale")return Response.json({output:[{type:"function_call",name:"resolve_action",arguments:JSON.stringify({choice:"cancel"})}]});
    return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({
      ...args,goal:null,intentDisposition:"keep",
    })}]});
  });
  const env={DB,OPENAI_API_KEY:"offline",COMPACT_CONTEXT:"true"};
  const toolsOn=idx=>requests[idx].tools.map(tool=>tool.name);
  await tick(env,true);
  assert.ok(!toolsOn(0).includes("cancel_sale"));
  assert.match((await tick(env,true)).toolOutcome,/Sale cancelled. No items sold/);
  assert.deepEqual(toolsOn(1),["resolve_action"]);
  assert.deepEqual(requests[1].tools[0].parameters.properties.choice.enum,["1","2","3","cancel"]);
  assert.match((await tick(env,true)).toolOutcome,/No matching shop quantity choice/);
  assert.ok(toolsOn(2).includes("sell_item")&&!toolsOn(2).includes("cancel_sale")&&!toolsOn(2).includes("confirm_sale"));
  assert.equal(sqlite.prepare("SELECT coins FROM vending_state WHERE id=1").get().coins,0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM garden_inventory WHERE kind='crop'").get().n,3);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM garden_transactions").get().n,0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM events WHERE action='SELL_CANCELLED'").get().n,1);
});
