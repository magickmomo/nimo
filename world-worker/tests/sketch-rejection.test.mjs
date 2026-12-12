import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

test("a blank sketch survives repeated malformed decisions and the next valid mark is saved",async t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  const {tick}=await loadWorldWorker();
  sqlite.exec(`INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture');
    INSERT INTO nimo_sketches(title,intention) VALUES('Open page','Draw a curve');
    INSERT INTO events(kind,action,content) VALUES
      ('tool','TRAVEL_OK','Arrived at the nook.'),
      ('thought','THINK','Try a sketch.'),
      ('tool','RESTED','Rested at the nook.'),
      ('tool','SKETCH_STARTED','Opened a page.'),
      ('system','ERROR','Tick error: network interruption.'),
      ('system','ERROR','Decision failed: Model decision failed (private draft option was offered)');`);
  const captures=[],archives=[];
  const privateString="PRIVATE_MODEL_OUTPUT";
  const mark={color:"#aabbcc",width:3,points:[[10,30],[50,5],[95,38]],media:"pencil",shape:"curve"};
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    const p=JSON.parse(init.body);
    assert.ok(p.tools.some(x=>x.name==="draft_social_post"));
    assert.ok(p.tools.some(x=>x.name==="draw_strokes"));
    const c=JSON.parse(p.input.split("\n\n").find(x=>x.startsWith("{")));
    captures.push(c);
    const n=captures.length;
    const name=n===4?"review_sketch":"draw_strokes";
    const args={sketchId:1,goal:null,intentDisposition:"keep",...(n===4?{}:{strokes:[n<=2?{...mark,color:privateString}:mark]})};
    return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify(args)}]});
  });
  const env={DB,OPENAI_API_KEY:"fixture",COMPACT_CONTEXT:"true",STRUCTURED_THINKING:"true",
    SOCIAL_DRAFTS_ENABLED:"true",ARCHIVES:{put:async(_key,body)=>archives.push(JSON.parse(body))}};
  for(let i=0;i<2;i++)assert.equal((await tick(env,true)).status,"model_error");
  assert.equal(sqlite.prepare("SELECT stroke_count AS n FROM nimo_sketches WHERE id=1").get().n,0);
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal((await tick(env,true)).status,"ok");
  assert.equal(sqlite.prepare("SELECT stroke_count AS n FROM nimo_sketches WHERE id=1").get().n,1);
  assert.equal(captures[0].sketchbook.active.lastRejectedAction,"Previous decision rejected; no action ran. Check the tool arguments.");
  for(const c of captures.slice(1,3)) {
    assert.deepEqual(c.recentExperiences.map(e=>e.action),["SKETCH_STARTED"]);
    assert.equal(c.sketchbook.active.lastRejectedAction,"Drawing rejected; no marks saved. Use a #RRGGBB colour.");
  }
  assert.equal(captures[3].sketchbook.active.lastRejectedAction,undefined);
  assert.deepEqual(captures[3].recentExperiences.map(e=>e.action),["SKETCH_DRAWN"]);
  assert.equal(archives[0].outcome.reasonCode,"sketch_input_invalid");
  assert.ok(!JSON.stringify({captures,archives}).includes(privateString));
  assert.ok(!JSON.stringify(sqlite.prepare("SELECT content FROM events WHERE action='ERROR'").all()).includes(privateString));
  assert.equal(captures.length,4,"never retry the provider inline");
  if(process.env.NIMO_SKETCH_PAYLOAD_SAMPLE){
    const {writeFileSync}=await import("node:fs");
    writeFileSync(process.env.NIMO_SKETCH_PAYLOAD_SAMPLE,JSON.stringify(archives[0].request));
  }
});

test("the offered drawing schema and same-turn recovery preserve good marks without a second model call",async t=>{
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  const {tick}=await loadWorldWorker();
  sqlite.exec(`INSERT INTO nimo_sketchbook VALUES(1,'2026-12-12','fixture');
    INSERT INTO nimo_sketches(title,intention) VALUES('Open page','Draw a curve');`);
  const start=[10,30],control=[50,5],end=[95,38];
  const curve={color:" aBc ",width:3,media:"pencil",geometry:{shape:"curve",start,control,end}};
  const line={color:"#010203",width:12,media:"brush",geometry:{shape:"line",points:[start,control,end]}};
  const invalid={...curve,geometry:{shape:"curve",start,end}};
  const outside={...line,geometry:{shape:"line",points:[start,[240,181]]}};
  let requests=0;
  t.mock.method(globalThis,"fetch",async (_url,init)=>{
    requests++;
    const {tools}=JSON.parse(init.body);
    const draw=tools.find(x=>x.name==="draw_strokes");
    assert.equal(draw.strict,true);
    const {minItems,maxItems,items}=draw.parameters.properties.strokes;
    assert.deepEqual([minItems,maxItems],[1,8]);
    const [lineSchema,curveSchema]=items.properties.geometry.anyOf;
    assert.deepEqual(lineSchema.required,["shape","points"]);
    assert.deepEqual(curveSchema.required,["shape","start","control","end"]);
    assert.equal(curveSchema.additionalProperties,false);
    assert.equal(curveSchema.properties.control.minItems,2);
    assert.equal(curveSchema.properties.control.maxItems,2);
    return Response.json({output:[{type:"function_call",name:"draw_strokes",arguments:JSON.stringify({
      sketchId:1,goal:null,intentDisposition:"keep",strokes:[invalid,curve,outside,line],
    })}]});
  });
  assert.equal((await tick({DB,OPENAI_API_KEY:"fixture",COMPACT_CONTEXT:"true",STRUCTURED_THINKING:"true"},true)).status,"ok");
  assert.equal(requests,1);
  const saved=sqlite.prepare("SELECT stroke_count,strokes_json FROM nimo_sketches WHERE id=1").get();
  assert.equal(saved.stroke_count,2);
  const [savedCurve,savedLine]=JSON.parse(saved.strokes_json);
  assert.equal(savedCurve.color,"#aabbcc");
  assert.equal(savedCurve.points.length,13);
  assert.deepEqual([savedCurve.points[0],savedCurve.points.at(-1)],[[10,30],[95,38]]);
  assert.deepEqual(savedLine,{points:[[10,30],[50,5],[95,38]],color:"#010203",width:12,media:"brush",opacity:.58});
  const event=sqlite.prepare("SELECT content FROM events WHERE action='SKETCH_DRAWN'").get().content;
  assert.match(event,/Normalized colour format on 1 mark/);
  assert.match(event,/Skipped 2 invalid mark/);
});
