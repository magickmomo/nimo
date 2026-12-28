import { isDeepStrictEqual } from "node:util";
import { readFile, readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const worker = "nimo-workshop-test";
const world = "nimo-world";
const requiredModules = ["entrypoint-assets.mjs", "projects.mjs", "worker.mjs"];
function assert(ok, message) { if (!ok) throw new Error(message); }
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map(k => [k,canonical(v[k])]));
  return v;
}
function config(settings) {
  const { annotations, ...rest } = settings;
  return canonical({...rest, bindings: [...settings.bindings].sort((a,b)=>a.name.localeCompare(b.name))});
}
function active(d) {
  const versions = d.deployments?.[0]?.versions;
  assert(versions?.length === 1 && versions[0].percentage === 100 && versions[0].version_id,
    "Expected one active publisher version at 100%");
  return versions[0].version_id;
}
async function parseModules(response) {
  const form = await response.formData();
  const modules = {};
  for (const [name, file] of form) {
    assert(typeof file !== "string" && !Object.hasOwn(modules,name),"Unexpected publisher content part");
    modules[name] = await file.text();
  }
  return modules;
}
function sameModules(a,b) { return isDeepStrictEqual(canonical(a),canonical(b)); }
export async function deployPublisher({account,token,modules,fetcher=fetch}) {
  assert(/^[a-f0-9]{32}$/i.test(account || "") && token,"Missing Cloudflare deployment credentials");
  assert(requiredModules.every(k=>typeof modules[k]==="string" && modules[k].length>0),"Missing required module");
  assert(Object.keys(modules).every(k=>/^[a-z0-9-]+\.mjs$/.test(k) && !k.endsWith(".test.mjs")),"Unexpected deployment module");
  const root = "https://api.cloudflare.com/client/v4/accounts/"+account+"/workers/scripts/";
  async function request(path,method="GET",body) {
    const response=await fetcher(root+path,{method,headers:{Authorization:"Bearer "+token},body});
    assert(response.ok, "Cloudflare "+method+" "+path+" failed with HTTP "+response.status);
    return response;
  }
  async function json(path,method="GET",body) {
    const result=await (await request(path,method,body)).json();
    assert(result.success===true,"Cloudflare operation failed: "+method+" "+path);
    return result.result;
  }
  async function snapshot() {
    const settings=await json(worker+"/settings");
    const subdomain=await json(worker+"/subdomain");
    assert(subdomain.enabled===false && subdomain.previews_enabled===false,"Publisher must remain private");
    assert(settings.bindings.some(b=>b.name==="PROJECT_REGISTRY" && b.type==="kv_namespace"),"Publisher registry missing");
    for(const name of ["WORKSHOP_GITHUB_TOKEN","WORKSHOP_REPOSITORY_TOKEN"])
      assert(settings.bindings.some(b=>b.name===name && b.type==="secret_text"),"Publisher secret binding missing: "+name);
    return {configuration:config(settings),subdomain};
  }
  const worldSettings=await json(world+"/settings");
  assert(worldSettings.bindings.some(b=>b.name==="WORKSHOP_WRITER" && b.type==="service" && b.service===worker && b.environment==="production"),"World publisher service binding does not match");
  const version=active(await json(worker+"/deployments"));
  const before=await snapshot();
  const current=await parseModules(await request(worker+"/content/v2"));
  assert(active(await json(worker+"/deployments"))===version,"Publisher changed while inspecting it");
  if(sameModules(current,modules)) return {status:"already_current",version};
  const form=new FormData();
  form.append("metadata",new Blob([JSON.stringify({main_module:"worker.mjs"})],{type:"application/json"}));
  for(const [name,source] of Object.entries(modules))
    form.append(name,new Blob([source],{type:"application/javascript+module"}),name);
  await json(worker+"/content","PUT",form);
  const afterVersion=active(await json(worker+"/deployments"));
  assert(afterVersion!==version,"Upload did not activate a new version");
  const after=await snapshot();
  assert(isDeepStrictEqual(after,before),"Publisher configuration changed unexpectedly");
  assert(sameModules(await parseModules(await request(worker+"/content/v2")),modules),"Deployed source does not match checkout");
  assert(active(await json(worker+"/deployments"))===afterVersion,"Publisher changed during verification");
  return {status:"deployed",version:afterVersion,previous:version};
}
async function main() {
  const base=new URL("../",import.meta.url);
  const names=(await readdir(base,{withFileTypes:true})).filter(x=>x.isFile()&&x.name.endsWith(".mjs")&&!x.name.endsWith(".test.mjs")).map(x=>x.name);
  const modules=Object.fromEntries(await Promise.all(names.map(async name=>[name,await readFile(new URL(name,base),"utf8")])));
  const result=await deployPublisher({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,modules});
  console.log("Workshop publisher "+result.status+"; active version "+result.version);
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
