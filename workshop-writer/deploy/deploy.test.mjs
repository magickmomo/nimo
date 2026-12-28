import { test } from "node:test";
import assert from "node:assert/strict";
import { deployPublisher } from "./deploy.mjs";
const account="a".repeat(32), token="not-a-real-token";
const modules={"worker.mjs":"export default {}","projects.mjs":"export {}","entrypoint-assets.mjs":"export {}"};
function mock({current={...modules,"projects.mjs":"old"},wrongBinding=false,publicRoute=false,changedSettings=false,wrongCode=false,split=false}={}) {
  let version="old",writes=0;
  const settings={compatibility_date:"2026-12-09",bindings:[{type:"kv_namespace",name:"PROJECT_REGISTRY",namespace_id:"registry"},{type:"secret_text",name:"WORKSHOP_GITHUB_TOKEN"},{type:"secret_text",name:"WORKSHOP_REPOSITORY_TOKEN"},{type:"plain_text",name:"WORKSHOP_PUBLISH_ENABLED",text:"true"}]};
  const json=result=>Response.json({success:true,result});
  const fetcher=async(url,{method,body})=>{
    const path=url.split("/workers/scripts/")[1];
    if(path==="nimo-world/settings")return json({bindings:[{type:"service",name:"WORKSHOP_WRITER",service:wrongBinding?"other":"nimo-workshop-test",environment:"production"}]});
    assert.ok(path.startsWith("nimo-workshop-test/"));
    const endpoint=path.split("/")[1];
    if(method==="GET") {
      if(endpoint==="settings")return json({...settings,bindings:changedSettings&&writes?settings.bindings.slice(1):settings.bindings,annotations:{version}});
      if(endpoint==="subdomain")return json({enabled:publicRoute,previews_enabled:false});
      if(endpoint==="deployments")return json({deployments:[{versions:[{version_id:version,percentage:split?50:100}]}]});
      if(endpoint==="content"){
        const form=new FormData();
        for(const [name,code] of Object.entries(current))form.append(name,new Blob([code],{type:"application/javascript+module"}),name);
        return new Response(form);
      }
    }
    assert.equal(method,"PUT");assert.equal(endpoint,"content");assert.equal(path,"nimo-workshop-test/content");
    assert.deepEqual(JSON.parse(await body.get("metadata").text()),{main_module:"worker.mjs"});
    assert.deepEqual([...body.keys()].sort(),["metadata",...Object.keys(modules)].sort());
    writes++;version="new";
    if(!wrongCode)current=Object.fromEntries(await Promise.all([...body].filter(([name])=>name!=="metadata").map(async([name,file])=>[name,await file.text()])));
    return json({id:"nimo-workshop-test"});
  };
  return {fetcher,writes:()=>writes};
}
async function run(m) {return deployPublisher({account,token,modules,fetcher:m.fetcher});}
test("content-only deployment preserves configuration and verifies exact module set",async()=>{
 const m=mock();assert.deepEqual(await run(m),{status:"deployed",version:"new",previous:"old"});assert.equal(m.writes(),1);
});
test("same code is a verified no-op",async()=>{
 const m=mock({current:modules});assert.deepEqual(await run(m),{status:"already_current",version:"old"});assert.equal(m.writes(),0);
});
test("wrong service binding, public access or split rollout fails before write",async()=>{
 for(const [params,error] of [[{wrongBinding:true},/binding does not match/],[{publicRoute:true},/remain private/],[{split:true},/100%/]]) {
  const m=mock(params);await assert.rejects(run(m),error);assert.equal(m.writes(),0);
 }
});
test("post-deployment configuration or source mismatch fails verification",async()=>{
 for(const [params,error] of [[{changedSettings:true},/registry missing/],[{wrongCode:true},/source does not match/]]) {
  const m=mock(params);await assert.rejects(run(m),error);assert.equal(m.writes(),1);
 }
});
