import {test} from "node:test";
import assert from "node:assert/strict";
import {operateProject} from "./projects.mjs";
const hash=n=>n.toString(16).padStart(40,"0");
function git({repo="hello-nimo/nimo-workshop",id=1489904998,privateRepo=true,seed={}}={}){
  const calls=[], refs=new Map([["main",hash(1)]]), commits=new Map([[hash(1),hash(2)]]), trees=new Map([[hash(2),new Map(Object.entries(seed))]]), blobs=new Map();
  let n=3;const next=()=>hash(n++);
  async function api(method,path,body,missing){
    calls.push({method,path,body});
    if(path==="/user")return {login:"hello-nimo"};
    const prefix="/repos/"+repo;
    if(path===prefix)return {full_name:repo,id,private:privateRepo,default_branch:"main",has_pages:!privateRepo};
    assert.ok(path.startsWith(prefix+"/git/"));
    const route=path.slice(prefix.length+4);
    if(method==="GET"&&route.startsWith("/ref/heads/")){
      const name=route.slice(11),sha=refs.get(name);
      if(!sha&&missing)return null;
      if(!sha)throw Error("missing");
      return {ref:"refs/heads/"+name,object:{sha}};
    }
    if(method==="GET"&&route.startsWith("/commits/"))return {tree:{sha:commits.get(route.slice(9))}};
    if(method==="GET"&&route.startsWith("/trees/")){
      const tree=trees.get(route.slice(7).split("?")[0]);
      return {truncated:false,tree:[...tree].map(([path,value])=>{
        const sha=next();blobs.set(sha,value);return {path,sha,type:"blob",mode:"100644",size:Buffer.byteLength(value)};
      })};
    }
    if(method==="GET"&&route.startsWith("/blobs/"))return {encoding:"base64",content:Buffer.from(blobs.get(route.slice(7))).toString("base64")};
    if(method==="POST"&&route==="/trees"){
      const contents=new Map(trees.get(body.base_tree));
      for(const x of body.tree){if(x.sha===null)contents.delete(x.path);else contents.set(x.path,x.content);}
      const sha=next(); trees.set(sha,contents);return {sha};
    }
    if(method==="POST"&&route==="/commits"){const sha=next();commits.set(sha,body.tree);return {sha};}
    if(method==="POST"&&route==="/refs"){refs.set(body.ref.slice(11),body.sha);return {};}
    if(method==="PATCH"&&route.startsWith("/refs/heads/")){
      assert.equal(body.force,false);refs.set(route.slice(12),body.sha);return {};
    }
    throw Error("Unexpected "+method+" "+route);
  }
  return {api,calls,files:ref=>trees.get(commits.get(refs.get(ref)))};
}
const write=(api,revision,file,content)=>operateProject(api,{operation:"write",slug:"clock",revision,file,content});
test("persistent files survive multiple revisions; source can be read in chunks",async()=>{
  const g=git();const start=await operateProject(g.api,{operation:"list"});
  const first=await write(g.api,start.revision,"index.html","a".repeat(900));
  const second=await write(g.api,first.revision,"src/main.js","console.log('clock')");
  assert.deepEqual((await operateProject(g.api,{operation:"list"})).projects,["clock"]);
  const read=await operateProject(g.api,{operation:"read",slug:"clock",file:"index.html"});
  assert.equal(read.content.length,800);assert.equal(read.nextOffset,800);
  assert.equal((await operateProject(g.api,{operation:"read",slug:"clock",file:"index.html",offset:800})).content.length,100);
  await assert.rejects(write(g.api,first.revision,"index.html","stale"),/stale_revision/);
  await assert.rejects(write(g.api,second.revision,"../secret.txt","bad"),/invalid_filename/);
  assert.equal(g.files("main").size,0);
  assert.equal(g.files("workshop/projects").size,2);
});
test("only explicit selected files published; no original private content or unrelated public files overwritten",async()=>{
  const g=git(),p=git({repo:"hello-nimo/creations",id:123,privateRepo:false,seed:{".nojekyll":"","README.md":"keep","other/index.html":"keep"}});
  const start=await operateProject(g.api,{operation:"list"});
  const a=await write(g.api,start.revision,"index.html","<h1>clock</h1>");
  const b=await write(g.api,a.revision,"private.txt","do not publish");
  const request={operation:"publish",slug:"clock",revision:b.revision,files:["index.html"]};
  await assert.rejects(operateProject(g.api,request),/publishing_disabled/);
  await assert.rejects(operateProject(g.api,request,{api:p.api,id:999}),/wrong_repo/);
  const result=await operateProject(g.api,request,{api:p.api,id:123});
  assert.equal(result.status,"release_committed");assert.equal(result.deploymentVerified,false);
  assert.deepEqual(Object.fromEntries(p.files("main")),{".nojekyll":"","README.md":"keep","other/index.html":"keep","clock/index.html":"<h1>clock</h1>"});
  await operateProject(g.api,{operation:"unpublish",slug:"clock"},{api:p.api,id:123});
  assert.equal(p.files("main").size,3);assert.equal(g.files("workshop/projects").size,2);
});
test("workflow-containing bases are refused",async()=>{
  const g=git({seed:{".github/workflows/run.yml":"bad"}});
  await assert.rejects(operateProject(g.api,{operation:"list"}),/unsafe_base/);
  assert.ok(g.calls.every(c=>c.method==="GET"));
});
