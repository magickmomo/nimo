import {cookies} from "next/headers";
import {redirect} from "next/navigation";
import {hasBetterAuthOwnerSession} from "../../../../lib/nimo-auth";
import {hasLegacyOwnerSession} from "../../../../lib/world-owner-session";
import {SocialDraftCard,type SocialDraft} from "./social-draft-card";
import "../../world.css";

export const dynamic="force-dynamic";
type DraftOutbox={enabled:boolean;drafts:SocialDraft[]};

async function loadDrafts():Promise<DraftOutbox|null>{
  const url=process.env.WORLD_WORKER_URL,secret=process.env.WORLD_INTERNAL_SECRET;
  if(!url||!secret)return null;
  try{
    const response=await fetch(url.replace(/\/$/,"")+"/social/drafts",{
      headers:{Authorization:"Bearer "+secret},cache:"no-store",signal:AbortSignal.timeout(10000)
    });
    if(!response.ok)return null;
    const data=await response.json() as DraftOutbox;
    return typeof data.enabled==="boolean"&&Array.isArray(data.drafts)?data:null;
  }catch{return null;}
}

export default async function SocialDrafts(){
  const request={cookies:await cookies()};
  const [password,legacy]=await Promise.all([hasBetterAuthOwnerSession(request),hasLegacyOwnerSession(request)]);
  if(!password&&!legacy)redirect("/login");
  const data=await loadDrafts();
  return <main className="world-page">
    <p className="eyebrow">Nimo · administrator</p>
    <h1>Social drafts</h1>
    <p className="lead">Thoughts and sketches Nimo chose to share. Only you can see these here. Nothing is posted automatically.</p>
    {!data?<p role="status">Social drafts aren’t available in this environment yet.</p>:
      !data.enabled?<p>Drafting is turned off in this environment.</p>:
      data.drafts.length===0?<p>No drafts yet. Nimo can choose to write one on a normal turn.</p>:
      data.drafts.map(draft=><SocialDraftCard key={draft.day} draft={draft}/>)}
    <p><a href="/world/settings">Back to settings</a></p>
  </main>;
}
