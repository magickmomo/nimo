import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createPrivateKey,createPublicKey,createHash,diffieHellman,hkdfSync,createDecipheriv} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
const tmp=process.env.RUNNER_TEMP, run=process.env.GITHUB_RUN_ID;
assert.match(run,/^\d+$/);
const local=process.argv[2];
const url="https://raw.githubusercontent.com/magickmomo/nimo/experiment/three-way-input-"+run+"/three-way.envelope.json";
let envelope=local?JSON.parse(readFileSync(local,"utf8")):null;
for(let i=0;!envelope&&i<59;i++){
  const r=await fetch(url,{signal:AbortSignal.timeout(8000),cache:"no-store",redirect:"error"}).catch(()=>null);
  if(r?.ok){const value=await r.text();assert.ok(value.length<=16000);envelope=JSON.parse(value);break;}
  if(r&&r.status!==404)throw Error("Encrypted input transport unavailable");
  await sleep(10000);
}
if(!envelope)throw Error("No encrypted input arrived; no paid calls made");
const b=s=>Buffer.from(s,"base64url");
const privateKey=createPrivateKey(readFileSync(tmp+"/transfer.key"));
const publicKey=createPublicKey({key:b(envelope.key),format:"der",type:"spki"});
const shared=diffieHellman({privateKey,publicKey});
const derived=hkdfSync("sha256",shared,Buffer.from(run),"nimo isolated prompt trial v1",32);
const unwrap=createDecipheriv("aes-256-gcm",derived,b(envelope.iv));
unwrap.setAuthTag(b(envelope.tag));
const data=JSON.parse(Buffer.concat([unwrap.update(b(envelope.payload)),unwrap.final()]));
const signed=new URL(data.url);
assert.equal(signed.protocol,"https:");
assert.match(signed.hostname,/^(?:[a-z\d-]+\.)?(?:oaiusercontent\.com|oaiusercontent\.net|blob\.core\.windows\.net)$/);
assert.ok(!signed.username&&!signed.password);
const response=await fetch(signed,{redirect:"error",signal:AbortSignal.timeout(90000)}).catch(()=>null);
if(!response?.ok)throw Error("Encrypted replay package unavailable");
const bytes=Buffer.from(await response.arrayBuffer());
assert.ok(bytes.length<=20_000_000);
if(createHash("sha256").update(bytes).digest("hex")!==data.sha)throw Error("Replay package digest mismatch");
const unpack=createDecipheriv("aes-256-gcm",b(data.key),b(data.iv));
unpack.setAuthTag(b(data.tag));
writeFileSync(tmp+"/three-input.tgz",Buffer.concat([unpack.update(bytes),unpack.final()]),{mode:0o600});
console.log("Verified the encrypted replay package.");
