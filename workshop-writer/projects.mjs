// Persistent private projects and explicitly selected static releases.
// All Git operations are limited to dedicated repos and fixed branches.
const privateRepo="hello-nimo/nimo-workshop";
const branch="main";
const root=repo=>"/repos/"+repo;
const sha=value=>{
  if(typeof value!=="string"||!(/^[0-9a-f]{40}$/).test(value))throw Error("invalid_revision");
  return value;
};
const slug=value=>{
  if(typeof value!=="string"||value.length>40||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))throw Error("invalid_slug");
  return value;
};
const filename=value=>{
  if(typeof value!=="string"||value.length>100||!/^([a-zA-Z0-9_-]+\/){0,3}[a-zA-Z0-9_-]+\.(html|css|js|json|svg|txt|md)$/.test(value))throw Error("invalid_filename");
  return value;
};
const bytes=value=>new TextEncoder().encode(value).length;
async function verify(api,repo,id,isPrivate){
  const user=await api("GET","/user");
  const info=await api("GET",root(repo));
  if(user.login!=="hello-nimo"||info.full_name!==repo||info.id!==id||info.private!==isPrivate||info.default_branch!=="main")throw Error("wrong_repo");
  if(!isPrivate&&info.has_pages!==true)throw Error("pages_not_enabled");
}
async function snapshot(api,repo,ref,allowMissing=false){
  const r=root(repo);
  const head=await api("GET",r+"/git/ref/heads/"+ref,undefined,allowMissing);
  if(!head)return null;
  const revision=sha(head.object?.sha);
  const tree=sha((await api("GET",r+"/git/commits/"+revision)).tree?.sha);
  const listing=await api("GET",r+"/git/trees/"+tree+"?recursive=1");
  if(listing.truncated!==false||!Array.isArray(listing.tree)||listing.tree.some(x=>typeof x.path!=="string"||/^\.github\/workflows(?:\/|$)/i.test(x.path)))throw Error("unsafe_base");
  return {revision,tree,rows:listing.tree};
}
function filesAt(snap,folder){
  return snap.rows.filter(x=>(folder?x.path.startsWith(folder+"/"):x.path!==".nojekyll")&&x.type!=="tree").map(x=>{
    if(x.type!=="blob"||x.mode!=="100644")throw Error("unsafe_file");
    return {...x,name:filename(folder?x.path.slice(folder.length+1):x.path),sha:sha(x.sha)};
  });
}
async function content(api,repo,row){
  if(!Number.isSafeInteger(row.size)||row.size<0||row.size>16000)throw Error("file_too_large");
  const blob=await api("GET",root(repo)+"/git/blobs/"+row.sha);
  if(blob.encoding!=="base64"||typeof blob.content!=="string"||blob.content.length>24000)throw Error("invalid_blob");
  const value=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(atob(blob.content),c=>c.charCodeAt(0)));
  if(bytes(value)!==row.size)throw Error("invalid_blob");
  return value;
}
async function commit(api,repo,ref,snap,changes,message,create=false){
  const r=root(repo);
  if(!changes.length)return snap.revision;
  const tree=sha((await api("POST",r+"/git/trees",{base_tree:snap.tree,tree:changes})).sha);
  const revision=sha((await api("POST",r+"/git/commits",{message,tree,parents:[snap.revision]})).sha);
  if(create)await api("POST",r+"/git/refs",{ref:"refs/heads/"+ref,sha:revision});
  else await api("PATCH",r+"/git/refs/heads/"+ref,{sha:revision,force:false});
  const confirmed=await api("GET",r+"/git/ref/heads/"+ref);
  if(confirmed.ref!=="refs/heads/"+ref||confirmed.object?.sha!==revision)throw Error("commit_unverified");
  return revision;
}
const entry=(path,content)=>({path,mode:"100644",type:"blob",content});
const remove=path=>({path,mode:"100644",type:"blob",sha:null});
function requireRevision(value,current){
  if(sha(value)!==current)throw Error("stale_revision");
}
function page(items,offset=0){
  offset??=0;
  if(!Number.isSafeInteger(offset)||offset<0||offset>items.length)throw Error("invalid_offset");
  return {items:items.slice(offset,offset+10),nextOffset:offset+10<items.length?offset+10:null};
}
// Read-only public catalogue. Never expose draft names, source, Git identifiers
// or pending records; only show a registered public release with Pages enabled.
// At most 20 KV reads and 20 GitHub reads (plus identity/list), within the
// existing project limit. A missing or disabled site is not a release.
export async function listPublishedWebsites(api,registry){
  const user=await api("GET","/user");
  if(user.login!=="hello-nimo")throw Error("wrong_repo");
  const records=await registry.list();
  if(records.list_complete!==true||records.keys.length>20)throw Error("project_limit");
  const sites=[];
  for(const {name} of records.keys){
    if(typeof name!=="string"||name.length>34||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)||name==="nimo-workshop"||name.endsWith("-draft"))continue;
    const record=await registry.get(name,{type:"json"});
    if(!Number.isSafeInteger(record?.releaseId)||record.releaseId<=0||record.releasePending)continue;
    const repo="hello-nimo/"+name;
    const info=await api("GET",root(repo),undefined,true);
    if(info?.id!==record.releaseId||info.full_name!==repo||info.private!==false||info.default_branch!=="main"||info.has_pages!==true)continue;
    sites.push({slug:name,url:"https://hello-nimo.github.io/"+name+"/"});
  }
  return sites.sort((a,b)=>a.slug.localeCompare(b.slug));
}

// Registry is private, operator-controlled storage; never adopt preexisting repos.
export async function operateProject(api,request,managed){
  await verify(api,privateRepo,1489904998,true);
  const {operation}=request;
  if(operation==="legacy"){
    if(typeof request.date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(request.date))throw Error("invalid_date");
    const old=await snapshot(api,privateRepo,"workshop/terminal-"+request.date,true);
    const suffix="-"+request.date;
    const projects=old?.rows.filter(x=>x.type==="blob"&&x.path.startsWith("projects/")&&x.path.endsWith(suffix+"/index.html")).map(x=>x.path.split("/")[1].slice(0,-suffix.length))??[];
    const selected=page(projects,request.offset);return {status:"ok",projects:selected.items,nextOffset:selected.nextOffset};
  }
  if(!managed)throw Error("repositories_disabled");
  const {api:git,registry,publishing}=managed;
  const user=await git("GET","/user");
  if(user.login!=="hello-nimo")throw Error("wrong_repo");
  const records=await registry.list();
  if(records.list_complete!==true||records.keys.length>20)throw Error("project_limit");
  if(operation==="list"){
    const selected=page(records.keys.map(x=>x.name).sort(),request.offset);
    return {status:"ok",projects:selected.items,nextOffset:selected.nextOffset};
  }
  const name=slug(request.slug);
  if(name.length>34||name==="nimo-workshop"||name.endsWith("-draft"))throw Error("invalid_slug");
  const draft="hello-nimo/"+name+"-draft",release="hello-nimo/"+name;
  let record=await registry.get(name,{type:"json"});
  async function createRepo(repo,isPrivate){
    if(await git("GET",root(repo),undefined,true))throw Error("project_exists");
    const info=await git("POST","/user/repos",{name:repo.split("/")[1],private:isPrivate,auto_init:true,has_issues:false,has_projects:false,has_wiki:false});
    if(!Number.isSafeInteger(info.id)||info.id<=0||info.full_name!==repo||info.private!==isPrivate)throw Error("wrong_repo");
    return info.id;
  }
  if(operation==="create"){
    if(record)throw Error("project_exists");
    if(records.keys.length>=20)throw Error("project_limit");
    // Reserve before creation; a failed or interrupted creation needs owner reconciliation.
    await registry.put(name,JSON.stringify({pending:true}));
    const id=await createRepo(draft,true);
    record={draftId:id};await registry.put(name,JSON.stringify(record));
    const snap=await snapshot(git,draft,branch);
    return {status:"saved",slug:name,revision:snap.revision};
  }
  if(!record||!Number.isSafeInteger(record.draftId))throw Error("not_found");
  await verify(git,draft,record.draftId,true);
  const snap=await snapshot(git,draft,branch);
  const files=filesAt(snap,"");
  if(operation==="inspect"){const selected=page(files.map(x=>({name:x.name,bytes:x.size})),request.offset);return {status:"ok",revision:snap.revision,files:selected.items,nextOffset:selected.nextOffset};}
  if(operation==="read"){
    const file=files.find(x=>x.name===filename(request.file));if(!file)throw Error("not_found");
    const value=await content(git,draft,file),offset=request.offset??0;
    if(!Number.isSafeInteger(offset)||offset<0||offset>value.length)throw Error("invalid_offset");
    const chunk=value.slice(offset,offset+800);
    return {status:"ok",revision:snap.revision,file:file.name,content:chunk,nextOffset:offset+chunk.length<value.length?offset+chunk.length:null};
  }
  if(["write","delete","import"].includes(operation)){
    requireRevision(request.revision,snap.revision);
    let changes=[];
    if(operation==="import"){
      if(files.some(x=>x.name!=="README.md"))throw Error("project_exists");
      if(typeof request.date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(request.date))throw Error("invalid_date");
      const old=await snapshot(api,privateRepo,"workshop/terminal-"+request.date);
      const legacy=filesAt(old,"projects/"+name+"-"+request.date);
      if(!legacy.some(x=>x.name==="index.html"))throw Error("not_found");
      for(const x of legacy)changes.push(entry(x.name,await content(api,privateRepo,x)));
    }else{
      const file=filename(request.file),old=files.find(x=>x.name===file);
      if(operation==="delete"){if(!old)throw Error("not_found");changes=[remove(file)];}
      else{
        if(typeof request.content!=="string"||bytes(request.content)>16000)throw Error("file_too_large");
        if(files.length+(old?0:1)>32||files.reduce((sum,x)=>sum+(x.name===file?0:x.size),0)+bytes(request.content)>64000)throw Error("project_too_large");
        changes=[entry(file,request.content)];
      }
    }
    const revision=await commit(git,draft,branch,snap,changes,"Workshop: "+operation+" "+name);
    return {status:"saved",slug:name,revision};
  }
  if(operation==="publish"||operation==="unpublish"){
    if(!publishing)throw Error("publishing_disabled");
    requireRevision(request.revision,snap.revision);
    let changes=[],selected=new Set();
    if(operation==="publish"){
      if(!Array.isArray(request.files)||request.files.length>32||!request.files.includes("index.html"))throw Error("invalid_release");
      selected=new Set(request.files.map(filename));
      if(selected.size!==request.files.length)throw Error("invalid_release");
      for(const f of selected){const row=files.find(x=>x.name===f);if(!row)throw Error("not_found");changes.push(entry(f,await content(git,draft,row)));}
      if(!record.releaseId){
        if(record.releasePending)throw Error("project_exists");
        record.releasePending=true;await registry.put(name,JSON.stringify(record));
        record.releaseId=await createRepo(release,false);delete record.releasePending;
        await registry.put(name,JSON.stringify(record));
      }
    }
    if(!record.releaseId)throw Error("not_found");
    // Public repo must be one we created, never the private source or an unrelated repo.
    const info=await git("GET",root(release));
    if(info.id!==record.releaseId||info.full_name!==release||info.private!==false||info.default_branch!=="main")throw Error("wrong_repo");
    const destination=await snapshot(git,release,"main"),prior=filesAt(destination,"");
    if(operation==="publish"){
      changes.push(entry(".nojekyll",""),...prior.filter(x=>!selected.has(x.name)).map(x=>remove(x.path)));
      const revision=await commit(git,release,"main",destination,changes,"Workshop: publish "+name);
      const pages=await git("GET",root(release)+"/pages",undefined,true);
      if(!pages)await git("POST",root(release)+"/pages",{source:{branch:"main",path:"/"}});
      const verified=await git("GET",root(release)+"/pages");
      if(verified.source?.branch!=="main"||verified.source?.path!=="/"||verified.cname)throw Error("pages_not_enabled");
      return {status:"release_committed",slug:name,revision,url:"https://hello-nimo.github.io/"+name+"/",deploymentVerified:false};
    }
    if(await git("GET",root(release)+"/pages",undefined,true))await git("DELETE",root(release)+"/pages");
    const revision=await commit(git,release,"main",destination,prior.map(x=>remove(x.path)),"Workshop: unpublish "+name);
    return {status:"removal_committed",slug:name,revision,deploymentVerified:false};
  }
  throw Error("invalid_operation");
}
