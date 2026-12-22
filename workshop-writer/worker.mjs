// Service-binding only. Private drafts and explicit static releases.
import {operateProject,listPublishedWebsites} from "./projects.mjs";
const repository="hello-nimo/nimo-workshop";
const root="/repos/"+repository;
const expectedId=1489904998;
const sha = value => {
  if(typeof value!=="string"||!(/^[0-9a-f]{40}$/).test(value))throw Error("invalid_git_id");
  return value;
};

function projectFiles(project) {
  if(!project||typeof project.slug!=="string"||project.slug.length>40||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.slug)||
      typeof project.indexHtml!=="string"||!project.indexHtml.trim()||typeof project.readme!=="string"||!project.readme.trim()||
      !(project.stylesheet===null||typeof project.stylesheet==="string")||!(project.script===null||typeof project.script==="string"))
    throw Error("invalid_project");
  const files={"index.html":project.indexHtml,"README.md":project.readme};
  if(project.stylesheet)files["styles.css"]=project.stylesheet;
  if(project.script)files["app.js"]=project.script;
  if(new TextEncoder().encode(JSON.stringify(files)).byteLength>12_000)throw Error("project_too_large");
  return {files,slug:project.slug};
}

export async function saveDraft(api,date,project){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error("invalid_date");
  const {slug,files}=projectFiles(project);
  const user=await api("GET","/user");
  if(user.login!=="hello-nimo")throw Error("wrong_owner");
  const repo=await api("GET",root);
  if(repo.id!==expectedId||repo.full_name!==repository||repo.private!==true||repo.default_branch!=="main")throw Error("wrong_repo");
  const branch="workshop/terminal-"+date;
  const path=root+"/git/ref/heads/"+branch;
  const existing=await api("GET",path,undefined,true);
  const parent=sha((existing??await api("GET",root+"/git/ref/heads/main")).object?.sha);
  const tree=sha((await api("GET",root+"/git/commits/"+parent)).tree?.sha);
  const listing=await api("GET",root+"/git/trees/"+tree+"?recursive=1");
  if(listing.truncated!==false||!Array.isArray(listing.tree)||listing.tree.some(row=>{
    const p=String(row.path).toLowerCase();
    return p===".github/workflows"||p.startsWith(".github/workflows/");
  }))throw Error("unsafe_base");
  const folder="projects/"+slug+"-"+date;
  // Replace only this project’s allowed files; retain other drafts and Git history.
  const allowed=new Set(["index.html","README.md","styles.css","app.js"]);
  const removals=listing.tree.filter(x=>x.type==="blob"&&String(x.path).startsWith(folder+"/")&&allowed.has(x.path.slice(folder.length+1))&&!Object.hasOwn(files,x.path.slice(folder.length+1))).map(x=>({path:x.path,type:"blob",mode:"100644",sha:null}));
  const newTree=sha((await api("POST",root+"/git/trees",{base_tree:tree,tree:Object.entries(files).map(([name,content])=>({
    path:folder+"/"+name,type:"blob",mode:"100644",content,
  })).concat(removals)})).sha);
  const commit=sha((await api("POST",root+"/git/commits",{message:"Private Terminal draft",tree:newTree,parents:[parent]})).sha);
  if(existing)await api("PATCH",root+"/git/refs/heads/"+branch,{sha:commit,force:false});
  else await api("POST",root+"/git/refs",{ref:"refs/heads/"+branch,sha:commit});
  const saved=await api("GET",path);
  if(saved.ref!=="refs/heads/"+branch||saved.object?.sha!==commit)throw Error("save_unverified");
  return {status:"saved"};
}

const github = (token,scope=root) => async (method,path,body,missing=false) => {
  if(scope==="managed"){
    if(!((method==="GET"&&path==="/user")||(method==="POST"&&path==="/user/repos")||/^\/repos\/hello-nimo\/[a-z0-9-]{1,40}(?:\/git\/[^?]+(?:\?recursive=1)?|\/pages)?$/.test(path)))throw Error("outside_workshop");
  }else if(path!=="/user"&&path!==scope&&!path.startsWith(scope+"/git/"))throw Error("outside_workshop");
  const response=await globalThis.fetch("https://api.github.com"+path,{
    method,redirect:"manual",
    headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json",
      "Content-Type":"application/json","X-GitHub-Api-Version":"2026-03-10","User-Agent":"Nimo-Workshop"},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
  });
  if(missing&&response.status===404)return null;
  if(!response.ok)throw Error("github_http_"+response.status);
  return response.status===204?{}:response.json();
};

export default {
  async fetch(request,env) {
    const path=new URL(request.url).pathname;
    if(request.method==="GET"&&path==="/websites"){
      const repoToken=env.WORKSHOP_REPOSITORY_TOKEN;
      if(env.WORKSHOP_REPOSITORIES_ENABLED!=="true"||!env.PROJECT_REGISTRY||typeof repoToken!=="string"||!/^github_pat_[A-Za-z0-9_]+$/.test(repoToken))
        return Response.json({error:"Website catalogue unavailable"},{status:503});
      try{
        return Response.json({sites:await listPublishedWebsites(github(repoToken,"managed"),env.PROJECT_REGISTRY)},{headers:{"Cache-Control":"private, no-store"}});
      }catch{return Response.json({error:"Website catalogue unavailable"},{status:502});}
    }
    if(request.method!=="POST"||!["/drafts","/projects"].includes(path))return new Response(null,{status:404});
    const token=env.WORKSHOP_GITHUB_TOKEN;
    if(typeof token!=="string"||!/^github_pat_[A-Za-z0-9_]+$/.test(token))return Response.json({status:"unavailable"},{status:503});
    try{
      // Bound the input while streaming before parsing it.
      const reader=request.body?.getReader();
      if(!reader)throw Error("missing_body");
      const decoder=new TextDecoder("utf-8",{fatal:true});
      let text="",size=0;
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>(path==="/projects"?100_000:16_000)){await reader.cancel();throw Error("body_too_large");}
        text+=decoder.decode(value,{stream:true});
      }
      const input=JSON.parse(text+decoder.decode());
      if(path==="/projects"){
        const repoToken=env.WORKSHOP_REPOSITORY_TOKEN;
        const managed=env.WORKSHOP_REPOSITORIES_ENABLED==="true"&&env.PROJECT_REGISTRY&&typeof repoToken==="string"&&/^github_pat_[A-Za-z0-9_]+$/.test(repoToken)
          ?{api:github(repoToken,"managed"),registry:env.PROJECT_REGISTRY,publishing:env.WORKSHOP_PUBLISH_ENABLED==="true"}:undefined;
        return Response.json(await operateProject(github(token),input,managed));
      }
      const {date,project}=input;
      if(date!==new Date().toISOString().slice(0,10))throw Error("date_mismatch");
      return Response.json(await saveDraft(github(token),date,project));
    }catch(error){
      if(path==="/projects"){
        const reason=error instanceof Error&&/^(invalid_[a-z]+|not_found|stale_revision|project_exists|publishing_disabled|repositories_disabled|project_limit|pages_not_enabled|file_too_large|project_too_large|unsafe_base|unsafe_file|wrong_repo|commit_unverified)$/.test(error.message)?error.message:"unavailable";
        return Response.json({status:"failed",reason},{status:409});
      }
      return Response.json({status:"not_saved"},{status:409});
    }
  },
};

// Preserve the old isolated test object's class binding; never run or reset it.
export class WorkshopRun {
  fetch(){return new Response(null,{status:410});}
}

