// Explicitly invoked synthetic comparison; no production access. The paid
// mode is never inferred from key availability. The output folder is local.
import {parseArgs} from "node:util";
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {build} from "esbuild";
import {drawingFixture,capturedAt} from "./drawing-replay-fixture.mjs";
import {compare} from "./production-replay.mjs";
const {values}=parseArgs({options:{out:{type:"string"},decisions:{type:"string",default:"20"},compare:{type:"string",default:"drawing-feedback"},"paid-cap-pence":{type:"string"}}});
if(!values.out)throw Error("Supply a private output directory");
const cap=values["paid-cap-pence"]===undefined?undefined:Number(values["paid-cap-pence"]);
if(!["drawing-feedback","drawing-program"].includes(values.compare))throw Error("Invalid drawing comparison");
const split=values.compare==="drawing-program"?2:4;
if(cap!==undefined&&(!Number.isSafeInteger(cap)||cap<split||cap>100||cap%split))throw Error("Use an equal split in whole pence, no more than £1");
const {outputFiles}=await build({entryPoints:[new URL("../src/artwork-inspection.ts",import.meta.url).pathname],bundle:true,write:false,platform:"node",format:"esm"});
const {artworkPng}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
mkdirSync(values.out,{recursive:true,mode:0o700});
const labels={};
const result=await compare({sql:drawingFixture({fuller:true}),capturedAt,decisions:Number(values.decisions),paidCapPence:cap,
 artworkSink:async(arm,art,initial)=>{
  const label=randomUUID();
  labels[label]={arm,initial,status:art.status};
  writeFileSync(join(values.out,label+".png"),await artworkPng(JSON.parse(art.strokes_json),art.paper_color),{mode:0o600});
 }},values.compare);
writeFileSync(join(values.out,"report.json"),JSON.stringify(result,null,2),{mode:0o600});
writeFileSync(join(values.out,"blind-key.json"),JSON.stringify(labels,null,2),{mode:0o600});
console.log(JSON.stringify({mode:cap===undefined?"scripted":"model",comparable:result.comparable,microGBP:result.microGBP,arms:result.arms.map(a=>({arm:a.arm,stop:a.stop,decisions:a.decisions,rejected:a.rejected,drawing:a.drawing,microGBP:a.microGBP,usage:a.requests.map(({input,output,cached,textBytes,imageCount})=>({input,output,cached,textBytes,imageCount}))}))}));
