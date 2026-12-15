const KEY="config/world-prompt-20261215-v2.txt";
const DIGEST="64708d30f643012ddce1d4389df36efb78fb37a2e653278c3f934d79821aaaa4";

// Do not ship the private prose in the public repository or accept mutable
// prompt text without verifying the exact reviewed bytes. Read failures keep
// the current prompt working and never add a second model call.
export async function readPinnedWorldPrompt(bucket:R2Bucket|undefined){
  try {
    const object=await bucket?.get(KEY);
    if(!object||object.size>12_000)return undefined;
    const bytes=await object.arrayBuffer();
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),
      byte=>byte.toString(16).padStart(2,"0")).join("");
    if(digest!==DIGEST)return undefined;
    return new TextDecoder().decode(bytes).trim()||undefined;
  }catch{
    console.warn("NIMO_FULL_WORLD_PROMPT_UNAVAILABLE");
    return undefined;
  }
}
