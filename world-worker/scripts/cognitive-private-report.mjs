// The repository is public. Only authenticated ciphertext may be uploaded.
// Keep the matching private key outside Git and outside GitHub Actions.
import {createCipheriv,createDecipheriv,createPublicKey,publicEncrypt,privateDecrypt,randomBytes,constants} from "node:crypto";
import {readFileSync,writeFileSync,renameSync} from "node:fs";
import {pathToFileURL} from "node:url";
const publicKeyPath=new URL("./cognitive-report-public.pem",import.meta.url);
export function outputText(data,kind){
 if(kind==="planning")return (data.output??[]).filter(x=>x.type==="message").flatMap(x=>x.content??[]).filter(x=>x.type==="output_text"||x.type==="refusal").map(x=>x.text??x.refusal??"").join("\n");
 return data.choices?.[0]?.message?.content??data.choices?.[0]?.message?.refusal??null;
}
export function encryptedReport(report,publicKey=readFileSync(publicKeyPath)){
 const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(report),"utf8"),cipher.final()]);
 const wrap=publicEncrypt({key:createPublicKey(publicKey),padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:"sha256"},key);
 return {format:"nimo-private-replay-v1",key:wrap.toString("base64"),iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),ciphertext:ciphertext.toString("base64")};
}
export function decryptReport(report,privateKey){
 if(report.format!=="nimo-private-replay-v1")throw Error("Invalid encrypted report");
 const key=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:"sha256"},Buffer.from(report.key,"base64"));
 const cipher=createDecipheriv("aes-256-gcm",key,Buffer.from(report.iv,"base64"));
 cipher.setAuthTag(Buffer.from(report.tag,"base64"));
 return JSON.parse(Buffer.concat([cipher.update(Buffer.from(report.ciphertext,"base64")),cipher.final()]).toString("utf8"));
}
export function saveEncryptedReport(path,report){
 const next=path+".tmp";
 writeFileSync(next,JSON.stringify(encryptedReport(report)),{mode:0o600,flag:"w"});
 renameSync(next,path);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [source,key,destination]=process.argv.slice(2);
 if(!source||!key||!destination)throw Error("Usage: cognitive-private-report.mjs encrypted.json private-key.pem output.json");
 writeFileSync(destination,JSON.stringify(decryptReport(JSON.parse(readFileSync(source,"utf8")),readFileSync(key)),null,2),{mode:0o600,flag:"wx"});
}
