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
test("repository operations fail closed without configured management",async()=>{
 const g=git();await assert.rejects(operateProject(g.api,{operation:"list"}),/repositories_disabled/);
 assert.ok(g.calls.every(c=>c.method==="GET"));
});
test("unrelated repository cannot be adopted",async()=>{
 const g=git(),records=new Map();
 const registry={list:async()=>({keys:[...records.keys()].map(name=>({name})),list_complete:true}),get:async n=>records.get(n)??null,put:async(n,v)=>records.set(n,JSON.parse(v))};
 const calls=[];const api=async(method,path)=>{calls.push({method,path});return path==="/user"?{login:"hello-nimo"}:{id:99};};
 await assert.rejects(operateProject(g.api,{operation:"create",slug:"clock"},{api,registry}),/project_exists/);
 assert.ok(calls.every(c=>c.method==="GET"));
});
test("registered identity mismatch blocks writes",async()=>{
 const g=git(),registry={list:async()=>({keys:[{name:"clock"}],list_complete:true}),get:async()=>({draftId:77})};
 const api=async(method,path)=>path==="/user"?{login:"hello-nimo"}:{id:99,full_name:"hello-nimo/clock-draft",private:true,default_branch:"main"};
 await assert.rejects(operateProject(g.api,{operation:"write",slug:"clock"},{api,registry}),/wrong_repo/);
});

test("independent repository lifecycle and selected release",async()=>{
 const legacy=git(), repos=new Map(), records=new Map(), pages=new Set();
 const registry={list:async()=>({keys:[...records.keys()].map(name=>({name})),list_complete:true}),get:async n=>records.get(n)??null,put:async(n,v)=>records.set(n,JSON.parse(v))};
 const api=async(method,path,body,missing)=>{
  if(path==="/user")return {login:"hello-nimo"};
  if(path==="/user/repos"){
   const repo="hello-nimo/"+body.name,id=100+repos.size;
   const g=git({repo,id,privateRepo:body.private,seed:{"README.md":"initial"}});
   repos.set(repo,g);return {id,full_name:repo,private:body.private};
  }
  const repo=path.split("/").slice(2,4).join("/"),g=repos.get(repo);
  if(!g){if(missing)return null;throw Error("missing repo");}
  if(path.endsWith("/pages")){
   if(method==="POST"){pages.add(repo);return {};}
   if(method==="DELETE"){pages.delete(repo);return {};}
   return pages.has(repo)?{source:{branch:"main",path:"/"}}:null;
  }
  return g.api(method,path,body,missing);
 };
 const managed={api,registry,publishing:true};
 const call=(operation,args={})=>operateProject(legacy.api,{operation,slug:"clock",...args},managed);
 let x=await call("create");
 assert.equal(x.status,"saved");
 x=await call("write",{revision:x.revision,file:"index.html",content:"<h1>Clock</h1>"});
 const stale=x.revision;
 x=await call("write",{revision:x.revision,file:"private.txt",content:"private sentinel"});
 await assert.rejects(call("write",{revision:stale,file:"index.html",content:"stale"}),/stale_revision/);
 const read=await call("read",{file:"index.html"});
 assert.equal(read.content,"<h1>Clock</h1>");
 const release=await call("publish",{revision:x.revision,files:["index.html"]});
 assert.equal(release.status,"release_committed");
 assert.equal(release.url,"https://hello-nimo.github.io/clock/");
 assert.equal(release.deploymentVerified,false);
 assert.equal(repos.get("hello-nimo/clock").files("main").has("private.txt"),false);
 assert.equal(repos.get("hello-nimo/clock-draft").files("main").get("private.txt"),"private sentinel");
 await call("unpublish",{revision:x.revision});
 assert.equal(pages.size,0);
 assert.equal(repos.get("hello-nimo/clock").files("main").has("index.html"),false);
});
