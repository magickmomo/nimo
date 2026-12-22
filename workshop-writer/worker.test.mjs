import assert from "node:assert/strict";
import {test} from "node:test";
import worker,{saveDraft} from "./worker.mjs";
const root="/repos/hello-nimo/nimo-workshop";
const day="2026-12-09", branch="refs/heads/workshop/terminal-"+day;
const project={slug:"clock",indexHtml:"<h1>clock</h1>",readme:"fixture",stylesheet:null,script:null};
const [parent,tree,newTree,commit]=["a","b","c","d"].map(c=>c.repeat(40));
const repo={id:1489904998,full_name:"hello-nimo/nimo-workshop",private:true,default_branch:"main"};
function stub(changes={}){
  const calls=[];
  const steps=[
    ["GET","/user",{login:"hello-nimo"}],["GET",root,repo],
    ["GET",root+"/git/ref/heads/workshop/terminal-"+day,null],
    ["GET",root+"/git/ref/heads/main",{object:{sha:parent}}],
    ["GET",root+"/git/commits/"+parent,{tree:{sha:tree}}],
    ["GET",root+"/git/trees/"+tree+"?recursive=1",{tree:[],truncated:false}],
    ["POST",root+"/git/trees",{sha:newTree}],["POST",root+"/git/commits",{sha:commit}],["POST",root+"/git/refs",{}],
    ["GET",root+"/git/ref/heads/workshop/terminal-"+day,{ref:branch,object:{sha:commit}}]
  ];
  const api=async(method,path,body)=>{
    const i=calls.length;
    assert.deepEqual([method,path],steps[i].slice(0,2));
    calls.push({method,path,body});return changes[i]??steps[i][2];
  };
  return {api,calls};
}
test("only an inert new draft branch is written and verified",async()=>{
  const {api,calls}=stub();
  assert.deepEqual(await saveDraft(api,day,project),{status:"saved"});
  assert.deepEqual(calls[8].body,{ref:branch,sha:commit});
  assert.equal(calls[6].body.tree.length,2);
  assert(calls[6].body.tree.every(x=>x.path.startsWith("projects/clock-"+day+"/")));
});
test("public repo and a workflow-containing base are refused before writes",async()=>{
  for(const [change,reason] of [[{1:{...repo,private:false}},/wrong_repo/],
    [{5:{tree:[{path:".github/workflows/run.yml"}],truncated:false}},/unsafe_base/]]){
    const {api,calls}=stub(change);await assert.rejects(saveDraft(api,day,project),reason);
    assert(calls.every(x=>x.method==="GET"));
  }
});
test("only the private service endpoint can accept source and missing token fails closed",async()=>{
  assert.equal((await worker.fetch(new Request("https://workshop.internal/drafts"),{})).status,404);
  assert.equal((await worker.fetch(new Request("https://workshop.internal/drafts",{method:"POST",body:"{}"}),{})).status,503);
});

test("same-day drafts append to the existing branch without force and remove obsolete optional files",async()=>{
  const calls=[];
  const api=async(method,path,body)=>{
    calls.push({method,path,body});
    if(path==="/user")return {login:"hello-nimo"};
    if(path===root)return repo;
    if(method==="GET"&&path===root+"/git/ref/heads/workshop/terminal-"+day)return {ref:branch,object:{sha:calls.some(c=>c.method==="PATCH")?commit:parent}};
    if(path===root+"/git/commits/"+parent)return {tree:{sha:tree}};
    if(path===root+"/git/trees/"+tree+"?recursive=1")return {truncated:false,tree:[{path:"projects/clock-"+day+"/app.js",type:"blob"},{path:"projects/other-"+day+"/index.html",type:"blob"}]};
    if(method==="POST"&&path===root+"/git/trees")return {sha:newTree};
    if(method==="POST"&&path===root+"/git/commits")return {sha:commit};
    if(method==="PATCH"&&path===root+"/git/refs/heads/workshop/terminal-"+day)return {};
    throw Error("Unexpected "+method+" "+path);
  };
  assert.deepEqual(await saveDraft(api,day,project),{status:"saved"});
  assert.deepEqual(calls.find(c=>c.method==="PATCH").body,{sha:commit,force:false});
  const changes=calls.find(c=>c.method==="POST"&&c.path.endsWith("/trees")).body.tree;
  assert.ok(changes.some(c=>c.path.endsWith("/app.js")&&c.sha===null));
  assert.ok(changes.every(c=>c.path.startsWith("projects/clock-"+day+"/")));
});

test("read-only website endpoint fails closed without registry and token",async()=>{
  assert.equal((await worker.fetch(new Request("https://workshop.internal/websites"),{})).status,503);
  assert.equal((await worker.fetch(new Request("https://workshop.internal/websites",{method:"POST",body:"{}"}),{})).status,404);
});

test("website catalogue GET only returns selected public links through the service binding",async()=>{
  const original=globalThis.fetch;
  const calls=[];
  globalThis.fetch=async(url,init)=>{
    calls.push({url,method:init.method});
    if(url.endsWith("/user"))return Response.json({login:"hello-nimo"});
    if(url.endsWith("/repos/hello-nimo/flower-guide"))return Response.json({id:42,full_name:"hello-nimo/flower-guide",private:false,default_branch:"main",has_pages:true,token:"private"});
    throw Error("Unexpected request");
  };
  try{
    const response=await worker.fetch(new Request("https://workshop.internal/websites"),{
      WORKSHOP_REPOSITORIES_ENABLED:"true",WORKSHOP_REPOSITORY_TOKEN:"github_pat_fixture",
      PROJECT_REGISTRY:{list:async()=>({list_complete:true,keys:[{name:"flower-guide"},{name:"unfinished"}]}),get:async name=>name==="flower-guide"?{releaseId:42,draftId:10}:{draftId:12}}
    });
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{sites:[{slug:"flower-guide",url:"https://hello-nimo.github.io/flower-guide/"}]});
    assert.equal(calls.length,2);
    assert.ok(calls.every(call=>call.method==="GET"));
  }finally{globalThis.fetch=original;}
});
