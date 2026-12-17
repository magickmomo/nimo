import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createPrivateKey,createPublicKey,createHash,diffieHellman,hkdfSync,createDecipheriv} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
const {RUNNER_TEMP:tmp,GITHUB_RUN_ID:run,GITHUB_TOKEN:token}=process.env;
assert.match(run,/^\d+$/);
assert.ok(token);
const url=new URL("https://api.github.com/repos/magickmomo/nimo/contents/goal-progress.envelope.json");
url.searchParams.set("ref","experiment/goal-progress-input-"+run);
let data;
for(let i=0;!data&&i<55;i++){
  const response=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github.raw+json"},
    redirect:"error",signal:AbortSignal.timeout(8000)}).catch(()=>null);
  if(response?.ok){const s=await response.text();assert.ok(s.length<30000);data=JSON.parse(s);break;}
  if(response&&response.status!==404)throw Error("Encrypted prompt transport unavailable");
  await sleep(10000);
}
assert.ok(data,"No prompt arrived; no paid calls");
const b=s=>Buffer.from(s,"base64url");
const privateKey=createPrivateKey(readFileSync(tmp+"/goal-progress-transfer.key"));
const publicKey=createPublicKey({key:b(data.key),format:"der",type:"spki"});
const shared=diffieHellman({privateKey,publicKey});
const key=hkdfSync("sha256",shared,Buffer.from(run),"nimo goal progress prompt v1",32);
const decrypt=createDecipheriv("aes-256-gcm",key,b(data.iv));
decrypt.setAuthTag(b(data.tag));
const prompt=Buffer.concat([decrypt.update(b(data.payload)),decrypt.final()]);
assert.equal(createHash("sha256").update(prompt).digest("hex"),"64708d30f643012ddce1d4389df36efb78fb37a2e653278c3f934d79821aaaa4");
writeFileSync(tmp+"/nimo-goal-progress-private/prompt.txt",prompt,{mode:0o600});
