import type {CapabilityEvidenceMatcher,CapabilityReceiptBinding,ConformsTo} from "./capability-contract";
/** One identity contract for planner targets, committed release receipts and
 * browser use. A planned site is stable; a browser observation is release-specific.
 * Model output may never supply the pinned revision itself. */
export const websiteEvents=["WEBSITE_DRAFT_SAVED","WEBSITE_REVIEWED","WEBSITE_VALIDATED","WEBSITE_RELEASE_COMMITTED"] as const;
export const browserEvents=["WEBSITE_OPENED","WEBSITE_INTERACTED"] as const;
export const isWebsiteEvent=(action:unknown):boolean=>websiteEvents.some(x=>x===action);
export const isBrowserEvent=(action:unknown):boolean=>browserEvents.some(x=>x===action);
export const validWebsiteSlug=(v:unknown):v is string=>typeof v==="string"&&v.length<=34&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)&&v!=="nimo-workshop"&&!v.endsWith("-draft");
export const validWebsiteRevision=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
export const validOpaqueProof=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{24}$/.test(v);
export const websiteSlug=(v:unknown):string|undefined=>typeof v==="string"&&v.startsWith("website:")&&validWebsiteSlug(v.slice(8))?v.slice(8):undefined;
export async function websiteProofReference(slug:string,revision:string){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(slug+"@"+revision));
 return Array.from(new Uint8Array(digest).slice(0,12),b=>b.toString(16).padStart(2,"0")).join("");
}
type Requirement={action:string;contains:string|null;websiteRevision?:string};
type Identity={slug:string;revision:string;firstDraft:boolean};
type Receipt={action:string|null;content:string;websiteReceipt?:Identity};
type Card={existing?:readonly {id:string;releaseProof?:string}[]};
function precedingRelease(events:readonly Requirement[],index:number,target:string|null){
 return events.slice(0,index).some(e=>e.action==="WEBSITE_RELEASE_COMMITTED"&&e.contains===target);
}
/** For an existing release bind to the opaque release proof already observed.
 * For a release created by this plan retain its stable identity until the
 * successful publish receipt supplies the actual new immutable revision. */
export function bindBrowserTargets<T extends Requirement>(events:readonly T[],card:Card):T[]{
 return events.map((e,i)=>{
  const slug=websiteSlug(e.contains);
  if(!isBrowserEvent(e.action)||!slug||precedingRelease(events,i,e.contains))return e;
  const proof=card.existing?.find(s=>s.id===slug)?.releaseProof;
  return validOpaqueProof(proof)?{...e,contains:proof}:e;
 });
}
export function validWebsiteRequirement(events:readonly Requirement[],index:number,stable:boolean){
 const e=events[index];
 if(isBrowserEvent(e.action))return validOpaqueProof(e.contains)||stable&&!!websiteSlug(e.contains)&&precedingRelease(events,index,e.contains);
 if(!isWebsiteEvent(e.action))return true;
 return e.action==="WEBSITE_DRAFT_SAVED"&&e.contains===null||validOpaqueProof(e.contains)||stable&&!!websiteSlug(e.contains);
}
export function pinWebsiteReceipt<T extends Requirement>(requirements:readonly T[],index:number,event:Receipt):T[]{
 if(event.action!=="WEBSITE_RELEASE_COMMITTED"||!event.websiteReceipt||!validWebsiteRevision(event.websiteReceipt.revision))return [...requirements];
 const {slug,revision}=event.websiteReceipt;
 const target="website:"+slug;
 return requirements.map((r,i)=>i>index&&isBrowserEvent(r.action)&&r.contains===target?{...r,websiteRevision:revision}:r);
}
export function matchesWebsiteReceipt(requirement:Requirement,event:Receipt,stable:boolean):boolean {
 const wanted=requirement.contains?.trim().toLowerCase()??null;
 const browser=isBrowserEvent(event.action);
 const match=(browser?/^Website browser (WEBSITE_[A-Z_]+) release proof ([a-f0-9]{24})\.$/:/^Website milestone (WEBSITE_[A-Z_]+) proof ([a-f0-9]{24})\.$/).exec(event.content);
 if(!match||match[1]!==event.action)return false;
 const slug=websiteSlug(wanted);
 if(slug){
  if(event.websiteReceipt?.slug!==slug)return false;
  // A stable browser reference without a pinned publish revision is never proof.
  return !browser||validWebsiteRevision(requirement.websiteRevision)&&event.websiteReceipt.revision===requirement.websiteRevision;
 }
 if(!browser&&event.action==="WEBSITE_DRAFT_SAVED"&&wanted===null)return stable?event.websiteReceipt?.firstDraft===true:true;
 return wanted===match[2];
}

// Compile-time checks: a binding preserves the concrete requirement subtype.
type WebsiteBindingContract = ConformsTo<CapabilityReceiptBinding<Requirement,Receipt>,typeof pinWebsiteReceipt>;
type WebsiteEvidenceContract = ConformsTo<CapabilityEvidenceMatcher<Requirement,Receipt,boolean>,typeof matchesWebsiteReceipt>;
