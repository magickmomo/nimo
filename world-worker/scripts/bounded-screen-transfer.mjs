import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createPrivateKey,createPublicKey,createHash,diffieHellman,hkdfSync,createDecipheriv} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
const tmp=process.env.RUNNER_TEMP, run=process.env.GITHUB_RUN_ID;
assert.match(run,/^\d+$/);
const local=process.argv[2];
const url="https://raw.githubusercontent.com/magickmomo/nimo/experiment/bounded-screen-input-"+run+"/bounded-screen.envelope.json";
let envelope=local?JSON.parse(readFileSync(local,"utf8")):null;
for(let i=0;!envelope&&i<47;i++){
  const r=await fetch(url,{signal:AbortSignal.timeout(8_000),cache:"no-store"});
  if(r.ok){const value=await r.text();assert.ok(value.length<28_000);envelope=JSON.parse(value);break;}
  if(r.status!==404)throw Error("Encrypted input transport unavailable");
  await sleep(12_000);
}
if(!envelope)throw Error("No encrypted prompt arrived; no paid calls made");
const b=s=>Buffer.from(s,"base64url");
const privateKey=createPrivateKey(readFileSync(tmp+"/transfer.key"));
const publicKey=createPublicKey({key:b(envelope.key),format:"der",type:"spki"});
const shared=diffieHellman({privateKey,publicKey});
const derived=hkdfSync("sha256",shared,Buffer.from(run),"nimo isolated prompt trial v1",32);
const cipher=createDecipheriv("aes-256-gcm",derived,b(envelope.iv));
cipher.setAuthTag(b(envelope.tag));
const plain=Buffer.concat([cipher.update(b(envelope.payload)),cipher.final()]);
assert.equal(createHash("sha256").update(plain).digest("hex"),"64708d30f643012ddce1d4389df36efb78fb37a2e653278c3f934d79821aaaa4");
writeFileSync(tmp+"/trial-prompt.txt",plain,{mode:0o600});
console.log("Verified the pinned comparison prompt.");
