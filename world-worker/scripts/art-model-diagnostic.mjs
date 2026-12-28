import {replay} from "./production-replay.mjs";
import {drawingFixture,capturedAt} from "./drawing-replay-fixture.mjs";
const model="meta/muse-ember-1.1",account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_AI_API_TOKEN;
if(!/^[a-f0-9]{32}$/i.test(account??"")||!token)throw Error("Missing credentials");
const realFetch=fetch;
let exactlyOnce=false;
await replay({sql:drawingFixture({fuller:true}),capturedAt,decisions:1,arm:"drawing-spatial",actorTrial:async original=>{
 if(exactlyOnce)throw Error("One diagnostic only");exactlyOnce=true;
 const payload=structuredClone(original);payload.model=model;payload.reasoning={effort:"high"};
 delete payload.prompt_cache_options;
 for(const m of payload.input??[])if(Array.isArray(m.content))for(const part of m.content)delete part.prompt_cache_breakpoint;
 if(Buffer.byteLength(JSON.stringify(payload))>30000||payload.max_output_tokens!==2200)throw Error("Diagnostic cap");
 const response=await realFetch("https://api.cloudflare.com/client/v4/accounts/"+account+"/ai/v1/responses",
   {method:"POST",redirect:"error",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","cf-aig-collect-log":"false","cf-aig-collect-log-payload":"false","cf-aig-skip-cache":"true"},body:JSON.stringify(payload),signal:AbortSignal.timeout(60000)});
 const data=await response.json().catch(()=>({}));
 const message=data.error?.message??data.errors?.[0]?.message??data.message??"";
 // Synthetic data only. Keep just the HTTP error classification, never any request or output.
 const diagnostic={http:response.status,code:data.error?.code??null,message:typeof message==="string"?message.replace(/[A-Za-z0-9_-]{32,}/g,"[redacted]").slice(0,500):null};
 process.stdout.write(JSON.stringify(diagnostic)+"\n");
 if(!response.ok)throw Error("Diagnostic HTTP error");
 return data;
}});
