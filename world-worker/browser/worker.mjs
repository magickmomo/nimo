import {launch} from "@cloudflare/playwright";
import {useRelease,validateInput} from "./interaction.mjs";

// Deploy as an un-routed Worker with a Browser Run binding only. The world
// calls it via service binding. No GitHub tokens, model keys, D1, R2 or secrets.
export default {
 async fetch(request,env){
  if(new URL(request.url).hostname!=="website-browser.internal"||new URL(request.url).pathname!=="/use"||request.method!=="POST")return new Response("Not found",{status:404});
  let input;try{const raw=await request.text();if(raw.length>22000)throw Error();input=validateInput(JSON.parse(raw));}catch{return new Response("Invalid request",{status:400});}
  let browser,timer;
  try{
   // The provider enforces deny-all egress for the browser's lifetime. If
   // guardrails aren't supported the launch fails; never retry without them.
   browser=await launch(env.BROWSER,{keep_alive:10000,recording:false,guardrails:{allowedDomains:[]}});
   const result=await Promise.race([useRelease(browser,input),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Browser time limit")),25000);})]);
   return Response.json(result);
  }catch{return new Response("Browser run unconfirmed",{status:503});}
  finally{clearTimeout(timer);if(browser)await browser.close().catch(()=>{});}
 }
};
