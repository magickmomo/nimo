// Persistent private projects and explicitly selected static releases.
// All Git operations are limited to dedicated repos and fixed branches.
const privateRepo="hello-nimo/nimo-workshop";
const publicRepo="hello-nimo/creations";
const branch="workshop/projects";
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
  return snap.rows.filter(x=>x.path.startsWith(folder+"/")&&x.type!=="tree").map(x=>{
    if(x.type!=="blob"||x.mode!=="100644")throw Error("unsafe_file");
    return {...x,name:filename(x.path.slice(folder.length+1)),sha:sha(x.sha)};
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
export async function operateProject(api,request,publishing){
  await verify(api,privateRepo,1489904998,true);
  const {operation}=request;
  const existing=await snapshot(api,privateRepo,branch,true);
  const snap=existing??await snapshot(api,privateRepo,"main");
  if(operation==="list"){
    const names=[...new Set(snap.rows.filter(x=>x.type==="blob"&&/^creations\/[a-z0-9-]+\//.test(x.path)).map(x=>x.path.split("/")[1]))].sort();
    const selected=page(names,request.offset);return {status:"ok",revision:snap.revision,projects:selected.items,nextOffset:selected.nextOffset};
  }
  if(operation==="legacy"){
    if(typeof request.date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(request.date))throw Error("invalid_date");
    const old=await snapshot(api,privateRepo,"workshop/terminal-"+request.date,true);
    const suffix="-"+request.date;
    const projects=old?.rows.filter(x=>x.type==="blob"&&x.path.startsWith("projects/")&&x.path.endsWith(suffix+"/index.html"))
      .map(x=>x.path.split("/")[1].slice(0,-suffix.length))??[];
    const selected=page(projects,request.offset);return {status:"ok",revision:snap.revision,projects:selected.items,nextOffset:selected.nextOffset};
  }
  const name=slug(request.slug),folder="creations/"+name;
  const files=filesAt(snap,folder);
  if(operation==="inspect"){const selected=page(files.map(x=>({name:x.name,bytes:x.size})),request.offset);return {status:"ok",revision:snap.revision,files:selected.items,nextOffset:selected.nextOffset};}
  if(operation==="read"){
    const file=files.find(x=>x.name===filename(request.file));
    if(!file)throw Error("not_found");
    const value=await content(api,privateRepo,file);
    const offset=request.offset??0;
    if(!Number.isSafeInteger(offset)||offset<0||offset>value.length)throw Error("invalid_offset");
    const chunk=value.slice(offset,offset+800);
    return {status:"ok",revision:snap.revision,file:file.name,content:chunk,nextOffset:offset+chunk.length<value.length?offset+chunk.length:null};
  }
  if(operation==="write"||operation==="delete"||operation==="import"){
    requireRevision(request.revision,snap.revision);
    let changes=[];
    if(operation==="import"){
      if(files.length)throw Error("project_exists");
      if(typeof request.date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(request.date))throw Error("invalid_date");
      const old=await snapshot(api,privateRepo,"workshop/terminal-"+request.date);
      const legacy=filesAt(old,"projects/"+name+"-"+request.date);
      if(!legacy.some(x=>x.name==="index.html"))throw Error("not_found");
      for(const x of legacy)changes.push(entry(folder+"/"+x.name,await content(api,privateRepo,x)));
    } else{
      const file=filename(request.file),old=files.find(x=>x.name===file);
      if(operation==="delete"){
        if(!old)throw Error("not_found");
        changes=[remove(folder+"/"+file)];
      }else{
        if(typeof request.content!=="string"||bytes(request.content)>16000)throw Error("file_too_large");
        if(files.length+(old?0:1)>32||files.reduce((sum,x)=>sum+(x.name===file?0:x.size),0)+bytes(request.content)>64000)throw Error("project_too_large");
        changes=[entry(folder+"/"+file,request.content)];
      }
    }
    const revision=await commit(api,privateRepo,branch,snap,changes,"Workshop: "+operation+" "+name,!existing);
    return {status:"saved",slug:name,revision};
  }
  if(operation==="publish"||operation==="unpublish"){
    if(!publishing)throw Error("publishing_disabled");
    const {api:publicApi,id}=publishing;
    await verify(publicApi,publicRepo,id,false);
    const destination=await snapshot(publicApi,publicRepo,"main");
    if(!destination.rows.some(x=>x.path===".nojekyll"&&x.type==="blob"&&x.mode==="100644"))throw Error("pages_not_enabled");
    const publicFolder=name, prior=filesAt(destination,publicFolder);
    let changes=[];
    if(operation==="publish"){
      requireRevision(request.revision,snap.revision);
      if(!Array.isArray(request.files)||request.files.length>32||!request.files.includes("index.html"))throw Error("invalid_release");
      const selected=new Set(request.files.map(filename));
      if(selected.size!==request.files.length)throw Error("invalid_release");
      for(const f of selected){
        const row=files.find(x=>x.name===f);
        if(!row)throw Error("not_found");
        changes.push(entry(publicFolder+"/"+f,await content(api,privateRepo,row)));
      }
      changes.push(...prior.filter(x=>!selected.has(x.name)).map(x=>remove(x.path)));
    }else{
      changes=prior.map(x=>remove(x.path));
    }
    const revision=await commit(publicApi,publicRepo,"main",destination,changes,"Workshop: "+operation+" "+name);
    return {status:operation==="publish"?"release_committed":"removal_committed",slug:name,revision,url:"https://hello-nimo.github.io/creations/"+name+"/",deploymentVerified:false};
  }
  throw Error("invalid_operation");
}
