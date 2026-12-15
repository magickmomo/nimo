import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createPrivateKey,createPublicKey,createHash,diffieHellman,hkdfSync,createDecipheriv} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
const tmp=process.env.RUNNER_TEMP, run=process.env.GITHUB_RUN_ID;
assert.match(run,/^\d+$/);
const local=process.argv[2];
const url="https://raw.githubusercontent.com/magickmomo/nimo/experiment/stopping-point-input-"+run+"/stopping-point.envelope.json";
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
const data=JSON.parse(plain);
const prompt=Buffer.from(data.prompt,"base64");
assert.equal(createHash("sha256").update(prompt).digest("hex"),"64708d30f643012ddce1d4389df36efb78fb37a2e653278c3f934d79821aaaa4");
const signed=new URL(data.snapshotUrl);
assert.equal(signed.protocol,"https:");
assert.equal(signed.hostname,"1ad59b064bfa3690063414a9906129e4.r2.cloudflarestorage.com");
assert.ok(!signed.username&&!signed.password);
const snapshot=await fetch(signed,{redirect:"error",signal:AbortSignal.timeout(90_000)}).catch(()=>{throw Error("Private copied snapshot download failed");});
if(!snapshot.ok)throw Error("Private copied snapshot unavailable");
const sql=Buffer.from(await snapshot.arrayBuffer());
assert.equal(createHash("sha256").update(sql).digest("hex"),"853d8af8c21b6bfa05d58e08c1eca109832e76bb44ccdd764529e4502a08e34d");
writeFileSync(tmp+"/trial-prompt.txt",prompt,{mode:0o600});
writeFileSync(tmp+"/world.sql",sql,{mode:0o600});
console.log("Verified the exact copied snapshot and prompt.");
