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
test("public repo, existing draft, and a workflow-containing base are refused before writes",async()=>{
  for(const [change,reason] of [[{1:{...repo,private:false}},/wrong_repo/],
    [{2:{ref:branch}},/daily_draft_exists/],[{5:{tree:[{path:".github/workflows/run.yml"}],truncated:false}},/unsafe_base/]]){
    const {api,calls}=stub(change);await assert.rejects(saveDraft(api,day,project),reason);
    assert(calls.every(x=>x.method==="GET"));
  }
});
test("only the private service endpoint can accept source and missing token fails closed",async()=>{
  assert.equal((await worker.fetch(new Request("https://workshop.internal/drafts"),{})).status,404);
  assert.equal((await worker.fetch(new Request("https://workshop.internal/drafts",{method:"POST",body:"{}"}),{})).status,503);
});
