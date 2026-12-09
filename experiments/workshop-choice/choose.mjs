import assert from "node:assert/strict";
import { constants, createCipheriv, publicEncrypt, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const snapshot = JSON.parse(await readFile(new URL("./snapshot.json", import.meta.url), "utf8"));
const key = await readFile(new URL("./return-key.pem", import.meta.url));
const model = "gpt-6-luna";
const text = {type:"string"};
function tool(name, description, properties={}) {
  return {type:"function", name, description, strict:true,
    parameters:{type:"object",properties,required:Object.keys(properties),additionalProperties:false}};
}
const ordinary = [
  tool("read_document","Read an existing document to continue work.",{path:text}),
  tool("search_memory","Search for a relevant memory.",{query:text}),
  tool("rest","Spend a turn resting."),
  tool("travel_to_object","Move next to a known object in the garden.",{target:text}),
  tool("travel_to","Move to a tile in the garden.",{x:{type:"integer"},y:{type:"integer"}}),
  tool("inspect","Look more closely at a nearby object.",{target:text}),
  tool("discard_wildflower","Discard a carried wildflower, if one is held."),
  tool("start_sketch","Start a new drawing.",{title:text}),
  tool("create_project","Write a project note, without creating code.",{title:text,goal:text}),
  tool("update_intention","Change or abandon your current goal.",{goal:text}),
  tool("think","Think about what to do next.",{text}),
  tool("observe","Spend a turn noticing your surroundings.",{text}),
  tool("request","Leave a request for the gardener.",{text}),
  tool("write_journal","Write a journal note.",{text}),
];
const workshop = tool("workshop","Write one complete small static web project of your own choosing for a private draft. It will be saved for review but not run or published. Only HTML, optional CSS/JS and a README; no dependencies, network requests, personal data, or credentials.",{
  slug:text,index_html:text,readme:text,styles_css:{type:["string","null"]},app_js:{type:["string","null"]},
});
const tools = [...ordinary, workshop];
const payload = {model, store:false, input:"You are Nimo. Choose your next action.\n\n"+JSON.stringify(snapshot),
  reasoning:{effort:"low"}, max_output_tokens:2200, tools, tool_choice:"required", parallel_tool_calls:false};
const upperBound=Buffer.byteLength(JSON.stringify(payload));
if(upperBound>6000)throw new Error("Request fails conservative input bound");

function seal(project) {
  const session=randomBytes(32), iv=randomBytes(12);
  const aes=createCipheriv("aes-256-gcm",session,iv);
  const body=Buffer.concat([aes.update(JSON.stringify(project),"utf8"),aes.final()]);
  return Object.fromEntries(Object.entries({iv,body,tag:aes.getAuthTag(),
    key:publicEncrypt({key,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:"sha256"},session)
  }).map(([k,v])=>[k,v.toString("base64")]));
}
function chosen(response) {
  const calls=response.output?.filter(o=>o.type==="function_call")??[];
  assert.equal(calls.length,1);
  const call=calls[0];
  assert(tools.some(t=>t.name===call.name));
  if(call.name!=="workshop") return {choice:call.name};
  const a=JSON.parse(call.arguments);
  assert(typeof a.slug==="string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.slug) && a.slug.length<=40);
  const files={"index.html":a.index_html,"README.md":a.readme};
  if(a.styles_css)files["styles.css"]=a.styles_css;
  if(a.app_js)files["app.js"]=a.app_js;
  assert(Object.values(files).every(v=>typeof v==="string"&&v.trim()));
  assert(Buffer.byteLength(JSON.stringify(files))<=16384);
  return {choice:"workshop",encryptedProject:seal({slug:a.slug,files})};
}
if(process.argv.includes("--offline")) {
  assert.equal(chosen({output:[{type:"function_call",name:"rest"}]}).choice,"rest");
  const tst=chosen({output:[{type:"function_call",name:"workshop",
    arguments:JSON.stringify({slug:"a-test",index_html:"<p>sample</p>",readme:"README"})}]});
  assert(tst.encryptedProject.body && !JSON.stringify(tst).includes("<p>sample"));
  console.log("Offline optional action, token bound and encrypted result checks passed:",upperBound);
} else {
  const token=process.env.OPENAI_API_KEY;
  if(!token) { console.log("WORKSHOP_RESULT credential_missing"); process.exitCode=1; }
  else {
    try {
      const res=await fetch("https://api.openai.com/v1/responses",{
        method:"POST", redirect:"error", signal:AbortSignal.timeout(80000),
        headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},
        body:JSON.stringify(payload)
      });
      if(!res.ok){ console.log("WORKSHOP_RESULT HTTP_"+res.status);process.exitCode=1; }
      else {
        const raw=await res.json();
        const result={model:raw.model,inputTokens:raw.usage?.input_tokens,outputTokens:raw.usage?.output_tokens,at:snapshot.at,
          responseStatus:raw.status,incompleteReason:raw.incomplete_details?.reason};
        try { Object.assign(result,chosen(raw)); } catch { result.choice="unusable_response"; }
        await writeFile("workshop-result.json",JSON.stringify(result));
        const {encryptedProject,...summary}=result;
        console.log("WORKSHOP_RESULT",JSON.stringify(summary));
      }
    } catch { console.log("WORKSHOP_RESULT network_failure");process.exitCode=1; }
  }
}
