// One synthetic fixture, one model, two revisions and two feedback modes.
// Never consult a production database. Paid execution is an explicit flag.
import assert from "node:assert/strict";
import {parseArgs} from "node:util";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL,fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
import {build} from "esbuild";
import {drawingFixture,capturedAt} from "./drawing-replay-fixture.mjs";
const {values}=parseArgs({options:{control:{type:"string"},out:{type:"string"},paid:{type:"boolean",default:false}}});
if(!values.control||!values.out)throw Error("Supply exact control checkout and output path");
const candidate=fileURLToPath(new URL("../../",import.meta.url)),control=resolve(values.control);
const root=resolve(values.out);
mkdirSync(root,{recursive:true,mode:0o700});
const sql=drawingFixture({fuller:true});
const pathFor=(repo,sub)=>join(repo,"world-worker",sub);
assert.equal(readFileSync(pathFor(control,"wrangler.toml"),"utf8"),readFileSync(pathFor(candidate,"wrangler.toml"),"utf8"),"Worker settings differ");
const {outputFiles}=await build({entryPoints:[pathFor(candidate,"src/artwork-inspection.ts")],bundle:true,write:false,platform:"node",format:"esm"});
const {artworkPng}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const controls=await import(pathToFileURL(pathFor(control,"scripts/production-replay.mjs")));
const treatment=await import(pathToFileURL(pathFor(candidate,"scripts/production-replay.mjs")));
const capPerArm=10,decisions=values.paid?20:3;
const labels={},arms=[];
const write=()=>{const comparable=values.paid&&arms.length===4&&arms.every(a=>a.stop==="complete"&&a.decisions===decisions&&a.snapshot===arms[0].snapshot&&a.model===arms[0].model)&&arms[0].settings===arms[1].settings&&arms[2].settings===arms[3].settings;
 writeFileSync(join(root,"report.json"),JSON.stringify({mode:values.paid?"model":"scripted",capPence:values.paid?40:null,comparable,arms,microGBP:values.paid?arms.reduce((sum,a)=>sum+a.microGBP,0):null},null,2),{mode:0o600});
 writeFileSync(join(root,"blind-key.json"),JSON.stringify(labels,null,2),{mode:0o600});
};
for(const mode of ["spatial","visual"])for(const [version,runner] of [["stroke-only",controls],["expressive",treatment]]){
 const pages=[];
 const candidateMarks=[{media:"pencil",color:"#dba653",width:1,opacity:.6,geometry:{shape:"ellipse",points:[[165,15],[203,53]]}},
  {media:"pencil",color:"#315134",width:1,opacity:.8,geometry:{shape:"polygon",points:[[65,110],[100,45],[134,110]]}},
  {media:"eraser",color:"#000000",width:6,opacity:null,geometry:{shape:"line",points:[[95,60],[110,60]]}}];
 const controlMarks=[{media:"pencil",color:"#315134",width:4,geometry:{shape:"line",points:[[100,45],[100,110]]}}];
 const scripted=(_p,n)=>({now:{choice:n===1?{action:"sketch",operation:"draw",target:1,strokes:version==="expressive"?candidateMarks:controlMarks}:n===2?{action:"sketch",operation:"review",target:1}:n===3?{action:"sketch",operation:"finish",target:1,status:"finished"}:{action:"remember",text:"Offline probe"},goal:null,intentDisposition:"keep"},next:[],doneWhen:null,goalAssessment:null});
 const result=await runner.replay({sql,capturedAt,decisions,arm:"drawing-"+mode,...(values.paid?{paidCapPence:capPerArm}:{respond:scripted}),artworkSink:async(_arm,art,initial)=>{
  const marks=JSON.parse(art.strokes_json),id=randomUUID();
  const filledPolygons=marks.filter(s=>s.shape==="polygon").length,ellipses=marks.filter(s=>s.shape==="ellipse").length,erasers=marks.filter(s=>s.media==="eraser").length;
  const customOpacity=marks.filter(s=>s.opacity!==undefined&&s.opacity!==(s.media==="brush"?.58:1)).length;
  const page={id,initial,status:art.status,intention:art.intention,strokes:marks.length,filledPolygons,ellipses,erasers,customOpacity};
  pages.push(page);labels[id]={version,mode,...page};
  writeFileSync(join(root,id+".png"),await artworkPng(marks,art.paper_color),{mode:0o600});
 }});
 const arm={...result,version,feedback:mode,pages};arms.push(arm);write();
 console.log(JSON.stringify({version,mode,stop:arm.stop,decisions:arm.decisions,rejected:arm.rejected,drawing:arm.drawing,pages:pages.map(({id,initial,status,strokes,filledPolygons,ellipses,erasers,customOpacity})=>({id,initial,status,strokes,filledPolygons,ellipses,erasers,customOpacity})),microGBP:arm.microGBP}));
 if(!values.paid){
  assert.equal(arm.stop,"complete");assert.equal(arm.rejected,0);assert.equal(arm.drawing.finalStatus,"finished");
  if(version==="expressive")assert.deepEqual([pages[0].filledPolygons,pages[0].ellipses,pages[0].erasers],[1,1,1]);
 }
 if(arm.stop!=="complete")throw Error("Incomplete replay; no further arms requested");
}
assert.equal(new Set(arms.map(a=>a.snapshot)).size,1);
assert.equal(arms[0].settings,arms[1].settings);assert.equal(arms[2].settings,arms[3].settings);
if(values.paid)assert.ok(arms.reduce((sum,a)=>sum+a.microGBP,0)<=400000);
