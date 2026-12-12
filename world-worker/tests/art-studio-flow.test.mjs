import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";

const {GALLERY_WALL,unpackGalleryInk}=await importTypeScript(new URL("../../shared/world-model/gallery-wall.ts",import.meta.url));
const {galleryWallSnapshot,listGalleryChoices}=await importTypeScript(new URL("../src/gallery-wall.ts",import.meta.url));

test("Nimo can choose paper, draw a brush curve, review, revise and hang his own finished art",async t=>{
  t.mock.timers.enable({apis:["Date"],now:new Date("2026-12-08T12:00:00.000Z")});
  const {DB,sqlite}=isolatedWorld();
  const {tick}=await loadWorldWorker();
  sqlite.prepare("UPDATE world_position SET x=?,y=?").run(GALLERY_WALL.x,GALLERY_WALL.y+1);
  sqlite.exec("INSERT INTO nimo_sketchbook VALUES(1,'2026-12-08','test')");
  const requestList=[];
  const mark={color:"#f1cf90",width:5,points:[[10,40],[60,5],[100,40]],media:"brush",shape:"curve"};
  const away=await listGalleryChoices(DB,{x:0,y:0});
  assert.deepEqual(away,[]);
  const moves=[
    ["start_sketch",{title:"A lamp in dusk",intention:"A warm curve against dark paper.",paper:"#233449"}],
    ["draw_strokes",{sketchId:1,strokes:[mark]}],
    ["review_sketch",{sketchId:1}],
    ["undo_sketch_stroke",{sketchId:1}],
    ["set_sketch_paper",{sketchId:1,paper:"#394b61"}],
    ["draw_strokes",{sketchId:1,strokes:[mark]}],
    ["finish_sketch",{sketchId:1,status:"finished"}],
    ["hang_artwork",{sketchId:1}],
    ["remember",{text:"Looking at the wall."}],
  ];
  t.mock.method(globalThis,"fetch",async(_url,init)=>{
    const request=JSON.parse(init.body);
    requestList.push(request);
    const [name,args]=moves.shift();
    assert.ok(request.tools.some(tool=>tool.name===name),name+" was not offered");
    if(name==="remember")assert.ok(!request.tools.some(tool=>tool.name==="hang_artwork"),"remove no-op rehang");
    return Response.json({output:[{type:"function_call",name,arguments:JSON.stringify({
      ...args,...(name==="remember"?{}:{goal:null}),intentDisposition:"keep",
    })}]});
  });
  const env={DB,OPENAI_API_KEY:"local-fixture",COMPACT_CONTEXT:"true"};
  const outcomes=[];
  for(let i=0;i<9;i++){
    const turn=await tick(env,true);
    assert.equal(turn.status,"ok",JSON.stringify(turn));
    outcomes.push(turn.toolOutcome);
    if(i===2)assert.equal(await galleryWallSnapshot(DB),null,"do not publish an active sketch");
  }
  assert.match(outcomes[2],/brush/i);
  assert.match(outcomes[3],/removed|undid/i);
  assert.match(outcomes[7],/hung/i);
  const art=await galleryWallSnapshot(DB);
  assert.equal(art.title,"A lamp in dusk");
  assert.equal(art.paper_color,"#394b61");
  const strokes=unpackGalleryInk(art.ink);
  assert.equal(strokes.length,1);
  assert.ok(strokes[0].points.length>3);
  assert.ok(strokes[0].opacity<1);
  assert.equal(requestList.length,9);
});
