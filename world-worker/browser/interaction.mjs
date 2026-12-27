// This isolated harness never navigates to external websites. It renders only
// files from the exact public release commit, served at a synthetic origin.
const ORIGIN="https://nimo-preview.invalid";
const PATH=/^(?:[A-Za-z0-9_-]+\/){0,3}[A-Za-z0-9_-]+\.(?:html|css|js|json|svg|txt|md)$/;
const SELECTOR='button, input:not([type=hidden]):not([type=password]):not([type=file]), textarea, select, a[href], [role=button]';
const MIME={html:"text/html; charset=utf-8",css:"text/css; charset=utf-8",js:"text/javascript; charset=utf-8",json:"application/json",svg:"image/svg+xml",txt:"text/plain; charset=utf-8",md:"text/plain; charset=utf-8"};
const CSP="default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const compact=(v,n)=>String(v??"").replace(/\s+/g," ").trim().slice(0,n);
const size=x=>new TextEncoder().encode(JSON.stringify(x)).length;
// Long instruction pages often put their form results at the bottom.
function pageExcerpt(value,limit){
 const text=String(value??"").replace(/\s+/g," ").trim();
 if(text.length<=limit)return text;
 const head=Math.floor((limit-3)*0.55);
 return text.slice(0,head)+" … "+text.slice(-(limit-3-head));
}
export function validateInput(input){
 if(!input||typeof input.slug!=="string"||input.slug.length>34||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug)||input.slug.endsWith("-draft")||input.slug==="nimo-workshop"||
  typeof input.release!=="string"||!/^[a-f0-9]{40}$/.test(input.release))throw Error("Invalid release");
 if(!Array.isArray(input.steps)||input.steps.length>5||!Array.isArray(input.expected)||input.expected.length>12||
 !input.storage||typeof input.storage!=="object"||Array.isArray(input.storage)||Object.keys(input.storage).length>32||size(input.storage)>16000||
 !Object.entries(input.storage).every(([k,v])=>k.length<=128&&typeof v==="string"&&v.length<=4096))throw Error("Invalid browser request");
 for(const s of input.steps){
  if(!s||!["fill","select","click"].includes(s.op)||!Number.isSafeInteger(s.target)||s.target<0||s.target>127||
    (s.op==="click"?s.value!==undefined:typeof s.value!=="string"||s.value.length>250)||!input.expected.some(c=>c?.target===s.target))throw Error("Invalid control step");
 }
 return input;
}
export async function fetchReleaseAsset(slug,release,path){
 // No redirects, credentials, private APIs, arbitrary URLs or model-controlled host.
 if(!PATH.test(path))return null;
 const url="https://raw.githubusercontent.com/hello-nimo/"+slug+"/"+release+"/"+path;
 const res=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(5000)});
 if(!res.ok)return null;
 if(Number(res.headers.get("Content-Length")??0)>32768)return null;
 const reader=res.body?.getReader();if(!reader)return null;
 const chunks=[];let total=0;for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>32768){await reader.cancel();return null;}chunks.push(value);}
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 return new TextDecoder().decode(bytes);
}
async function snapshot(page){
 const controls=await page.locator(SELECTOR).evaluateAll(elements=>elements.slice(0,128).flatMap((e,target)=>{
  const r=e.getBoundingClientRect(),style=getComputedStyle(e);
  if(!r.width||!r.height||style.visibility==="hidden"||style.display==="none"||e.disabled)return [];
  const tag=e.tagName.toLowerCase(),type=String(e.type??"").toLowerCase();
  if(tag==="input"&&["password","file","hidden"].includes(type))return [];
  let label=String(e.getAttribute("aria-label")||Array.from(e.labels??[],x=>x.innerText).join(" ")||e.getAttribute("placeholder")||e.innerText||e.name||e.id||e.value||tag).replace(/\s+/g," ").trim().slice(0,100);
  if(tag==="select")label=(label+" Options: "+Array.from(e.options??[],o=>o.value+":"+o.text).slice(0,8).join(", ")).slice(0,100);
  // Flags are observations only; never expose unsaved field text.
  const required=Boolean(e.required&&["input","select","textarea"].includes(tag));
  const hasValue=type==="checkbox"||type==="radio"?Boolean(e.checked):Boolean(e.value);
  return [{target,tag,type,label,...(required?{required,hasValue}:{})}];
 }).slice(0,12));
 const text=await page.locator("body").innerText({timeout:2000});
 return {controls,text:pageExcerpt(text,900)};
}
const same=(a,b)=>a&&b&&a.target===b.target&&a.tag===b.tag&&a.type===b.type&&a.label===b.label;
export async function useRelease(browser,raw,readAsset=fetchReleaseAsset){
 const input=validateInput(raw),errors=[];
 const error=s=>{const msg=compact(s,160);if(errors.length<8&&!errors.includes(msg))errors.push(msg);};
 const context=await browser.newContext({offline:true,serviceWorkers:"block",acceptDownloads:false,javaScriptEnabled:true});
 try{
  // Browser Run adds latched outbound deny-all at launch. Offline + interception
  // + CSP are defense in depth, including for local Chromium tests.
  await context.routeWebSocket(/.*/,ws=>ws.close({code:1008,reason:"Network disabled"}));
  const prefix="/"+input.slug+"/";
  let count=0,total=0,mainLoaded=false;
  const cache=new Map();
  await context.route("**/*",async route=>{
   let asset="unknown";
   try{
    const req=route.request(),url=new URL(req.url());
    if(req.method()!=="GET"||url.origin!==ORIGIN||!url.pathname.startsWith(prefix)){
     error("External navigation/request blocked");await route.abort();return;
    }
    const path=url.pathname.slice(prefix.length)||"index.html";asset=path;
    if(!PATH.test(path)){error("Unsupported local asset path");await route.abort();return;}
    if(++count>24){error("Asset request limit reached");await route.abort();return;}
    let body=cache.get(path);
    if(body===undefined){
     body=await readAsset(input.slug,input.release,path);
     if(typeof body!=="string"){error("Missing release asset: "+path);await route.fulfill({status:404,body:"Not found",contentType:"text/plain"});return;}
     total+=new TextEncoder().encode(body).length;if(total>180000){error("Release asset size limit reached");await route.abort();return;}
     cache.set(path,body);
    }
    if(path==="index.html")mainLoaded=true;
    await route.fulfill({status:200,body,headers:{"Content-Type":MIME[path.split(".").at(-1)],"Content-Security-Policy":CSP,"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Cache-Control":"no-store"}});
   }catch{error("Release asset could not be loaded: "+asset);await route.abort().catch(()=>{});}
  });
  await context.addInitScript(({origin,values})=>{
   if(location.origin!==origin||sessionStorage.getItem("__nimo_browser_restored"))return;
   sessionStorage.setItem("__nimo_browser_restored","1");
   // Only our private browser session sees these values, never the public Pages site.
   for(const [key,val] of Object.entries(values))if(localStorage.getItem(key)===null)localStorage.setItem(key,val);
  },{origin:ORIGIN,values:input.storage});
  const page=await context.newPage();
  context.on("page",p=>{if(p!==page){error("Popup blocked");p.close().catch(()=>{});}});
  page.on("pageerror",e=>error("Script error: "+e.message));
  page.on("console",m=>{if(m.type()==="error"||m.type()==="warning")error(m.text());});
  page.on("dialog",d=>{error("Page dialog dismissed");d.dismiss().catch(()=>{});});
  page.setDefaultTimeout(1800);
  const response=await page.goto(ORIGIN+prefix,{waitUntil:"load",timeout:9000});
  if(!mainLoaded||!response?.ok()||new URL(page.url()).origin!==ORIGIN)throw Error("Release entrypoint unavailable");
  let current=await snapshot(page),completed=0;
  for(const step of input.steps){
   const expected=input.expected.find(c=>c.target===step.target);
   const actual=current.controls.find(c=>c.target===step.target);
   if(!same(expected,actual)){error("Displayed control changed; reopen before interacting");break;}
   try{
    const loc=page.locator(SELECTOR).nth(step.target);
    if(step.op==="fill"){
     if(!["input","textarea"].includes(actual.tag)||["checkbox","radio","button","submit","reset","image","file","password","hidden","range","color"].includes(actual.type))throw Error("Not a text field");
     await loc.fill(step.value);
    }else if(step.op==="select"){
     if(actual.tag!=="select")throw Error("Not a select field");
     await loc.selectOption(step.value);
    }else await loc.click({timeout:1800});
    // Return state of the actual page, not a model assertion that the app worked.
    if(new URL(page.url()).origin!==ORIGIN||!new URL(page.url()).pathname.startsWith(prefix))throw Error("Navigation outside release");
    current=await snapshot(page);completed++;
   }catch(e){error("Control action not completed: "+compact(e.message,100));break;}
  }
  const pairs=await page.evaluate(()=>Object.entries(localStorage).slice(0,33));
  const stored=Object.fromEntries(pairs);
  if(pairs.length>32||size(stored)>16000||!pairs.every(([k,v])=>k.length<=128&&typeof v==="string"&&v.length<=4096)){
   error("Private storage limit reached; previous data retained");
   return {slug:input.slug,release:input.release,observed:true,...current,errors,completed:0,storage:input.storage};
  }
  return {slug:input.slug,release:input.release,observed:true,...current,errors,completed,storage:stored};
 }finally{await context.close();}
}
