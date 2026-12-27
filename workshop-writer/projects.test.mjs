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

test("website catalogue exposes only registered public Pages releases and never writes",async()=>{
  const {listPublishedWebsites}=await import("./projects.mjs");
  const records={
    "clock":{draftId:1,releaseId:2},"private-draft-only":{draftId:3},
    "unpublished":{draftId:4,releaseId:5},"wrong-repo":{releaseId:6},
    "now-private":{releaseId:7},"pending":{releaseId:8,releasePending:true},
    "missing":{releaseId:9},"bad/slug":{releaseId:10}
  };
  const registry={list:async()=>({keys:Object.keys(records).map(name=>({name})),list_complete:true}),get:async name=>records[name]};
  const calls=[];
  const api=async(method,path,body,missing)=>{
    calls.push({method,path});assert.equal(method,"GET");
    if(path==="/user")return {login:"hello-nimo"};
    assert.equal(missing,true);
    const slug=path.split("/").at(-1);
    if(slug==="missing")return null;
    return {id:slug==="wrong-repo"?99:records[slug].releaseId,full_name:"hello-nimo/"+slug,private:slug==="now-private",default_branch:"main",has_pages:slug!=="unpublished",secret:"not returned"};
  };
  assert.deepEqual(await listPublishedWebsites(api,registry),[{slug:"clock",url:"https://hello-nimo.github.io/clock/"}]);
  assert.equal(calls.length,6);
  assert.ok(!calls.some(c=>c.path.includes("private-draft-only")||c.path.includes("pending")));
  await assert.rejects(listPublishedWebsites(async()=>({login:"not-nimo"}),registry),/wrong_repo/);
  await assert.rejects(listPublishedWebsites(api,{list:async()=>({keys:[],list_complete:false})}),/project_limit/);
});

test("one-action managed draft, static review/validation and selected release keep private revisions distinct",async()=>{
 const legacy=git();
 const records=new Map(), repos=new Map();
 const registry={list:async()=>({keys:[...records.keys()].map(name=>({name})),list_complete:true}),get:async n=>records.get(n)??null,put:async(n,v)=>records.set(n,JSON.parse(v))};
 let id=100;const pages=new Set();
 const managed={registry,publishing:true,api:async(method,path,body,missing)=>{
   if(path==="/user")return {login:"hello-nimo"};
   if(method==="POST"&&path==="/user/repos"){
     const name="hello-nimo/"+body.name, newId=id++;
     repos.set(name,git({repo:name,id:newId,privateRepo:body.private,seed:{"README.md":"initial"}}));
     return {id:newId,full_name:name,private:body.private};
   }
   const name=path.match(/^\/repos\/(hello-nimo\/[^/]+)/)?.[1], repo=repos.get(name);
   if(!repo&&missing)return null;
   assert.ok(repo);
   if(path.endsWith("/pages")){
     if(method==="POST"){pages.add(name);return {};}
     if(method==="DELETE"){pages.delete(name);return {};}
     return pages.has(name)?{source:{branch:"main",path:"/"},cname:null}:null;
   }
   return repo.api(method,path,body,missing);
 }};
 const op=request=>operateProject(legacy.api,request,managed);
 const project={slug:"clock",indexHtml:"<h1>Clock</h1>",readme:"Private notes",stylesheet:null,script:"console.log('clock')"};
 const saved=await op({operation:"save_draft",slug:"clock",project});
 assert.equal(saved.status,"saved");assert.equal(saved.hasIndex,true);
 assert.equal(repos.size,1);
 assert.equal(repos.get("hello-nimo/clock-draft").files("main").get("index.html"),project.indexHtml);
 await assert.rejects(op({operation:"save_draft",slug:"clock",project}),/project_exists/);
 const review=await op({operation:"review",slug:"clock",revision:saved.revision});
 assert.equal(review.status,"reviewed");assert.deepEqual(review.issues,[]);
 await assert.rejects(op({operation:"validate",slug:"clock",revision:saved.revision,files:["index.html","missing.js"]}),/not_found/);
 assert.equal((await op({operation:"validate",slug:"clock",revision:saved.revision,files:["index.html"]})).status,"validated");
 const broken=await op({operation:"write",slug:"clock",revision:saved.revision,file:"index.html",content:'<script src="script.js"></script>'});
 const brokenReview=await op({operation:"review",slug:"clock",revision:broken.revision});
 assert.deepEqual(brokenReview.issues,["Missing local asset: script.js"]);
 const blocked=await op({operation:"publish",slug:"clock",revision:broken.revision,files:["index.html","app.js"]});
 assert.equal(blocked.status,"release_check_failed");assert.equal(repos.size,1);
 const repaired=await op({operation:"write",slug:"clock",revision:broken.revision,file:"index.html",content:'<script src="app.js"></script>'});
 const omitted=await op({operation:"validate",slug:"clock",revision:repaired.revision,files:["index.html"]});
 assert.deepEqual(omitted.issues,["Missing local asset: app.js"]);
 const omittedPublish=await op({operation:"publish",slug:"clock",revision:repaired.revision,files:["index.html"]});
 assert.equal(omittedPublish.status,"release_check_failed");assert.equal(repos.size,1);
 const edited=await op({operation:"write",slug:"clock",revision:repaired.revision,file:"index.html",content:"<h1>New</h1>"});
 await assert.rejects(op({operation:"publish",slug:"clock",revision:saved.revision,files:["index.html"]}),/stale_revision/);
 const release=await op({operation:"publish",slug:"clock",revision:edited.revision,files:["index.html"]});
 assert.equal(release.draftRevision,edited.revision);assert.equal(release.deploymentVerified,false);
 assert.deepEqual([...repos.get("hello-nimo/clock").files("main").keys()].sort(),[".nojekyll","index.html"]);
 assert.equal(repos.get("hello-nimo/clock-draft").files("main").get("README.md"),"Private notes");
});
