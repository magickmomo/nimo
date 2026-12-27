import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {DEFAULT_APPEARANCE,parseAppearance}=await importTypeScript(new URL("../../shared/world-model/character-appearance.ts",import.meta.url));
test("strict cosmetic parameter validation",()=>{
  assert.deepEqual(parseAppearance(DEFAULT_APPEARANCE),DEFAULT_APPEARANCE);
  for(const bad of [{...DEFAULT_APPEARANCE,width:99},{...DEFAULT_APPEARANCE,eyes:"url(evil)"},{...DEFAULT_APPEARANCE,extra:true},{...DEFAULT_APPEARANCE,base:"other"},null])assert.equal(parseAppearance(bad),null);
});
test("owner versions save, apply and rollback without touching world state",async t=>{
  const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
  const worker=(await loadWorldWorker()).default,env={DB,WORLD_INTERNAL_SECRET:"fixture-secret"};
  const worldBefore=sqlite.prepare("SELECT state FROM world WHERE id=1").get().state;
  async function req(path,body,auth=true){
    return worker.fetch(new Request("https://fixture.test"+path,{method:body===undefined?"GET":"POST",headers:auth?{Authorization:"Bearer fixture-secret","Content-Type":"application/json"}:{},body:body===undefined?undefined:JSON.stringify(body)}),env,{});
  }
  const owner="/character-appearance/owner",pub="/character-appearance";
  assert.equal((await req(owner,undefined,false)).status,401);
  assert.equal((await req(owner,{action:"save",name:"bad",appearance:DEFAULT_APPEARANCE,apply:true},false)).status,401);
  assert.deepEqual(await (await req(pub)).json(),{appearance:DEFAULT_APPEARANCE});
  const changed={...DEFAULT_APPEARANCE,crownTaper:.13,shell:"#aabbcc"};
  let res=await req(owner,{action:"save",name:"Draft",appearance:changed,apply:false});assert.equal(res.status,200);
  let h=await res.json();assert.equal(h.activeId,null);const id=h.versions[0].id;
  assert.equal((await req(owner,{action:"save",name:"Invalid",appearance:{...changed,legLength:3},apply:true})).status,400);
  h=await (await req(owner,{action:"apply",id})).json();assert.equal(h.activeId,id);
  assert.deepEqual(await (await req(pub)).json(),{appearance:changed});
  h=await (await req(owner,{action:"save",name:"Second",appearance:DEFAULT_APPEARANCE,apply:true})).json();assert.equal(h.versions.length,2);assert.notEqual(h.activeId,id);
  h=await (await req(owner,{action:"apply",id})).json();assert.equal(h.activeId,id);
  h=await (await req(owner,{action:"apply",id:null})).json();assert.equal(h.activeId,null);
  assert.deepEqual(await (await req(pub)).json(),{appearance:DEFAULT_APPEARANCE});
  assert.equal(sqlite.prepare("SELECT state FROM world WHERE id=1").get().state,worldBefore);
});
