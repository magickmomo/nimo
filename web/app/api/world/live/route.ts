import { NextRequest, NextResponse } from "next/server";
import { hasOwnerSession } from "../../../../lib/world-owner-session";

export const dynamic = "force-dynamic";

/** Small status snapshot only; no journal, documents or observation history. */
export async function GET(req: NextRequest) {
  const url=process.env.WORLD_WORKER_URL;
  const secret=process.env.WORLD_INTERNAL_SECRET;
  if(!url||!secret)
    return NextResponse.json({error:"World Worker is not configured yet."},{status:503});
  try {
    const owner=await hasOwnerSession(req);
    const read=(path:string)=>fetch(url.replace(/\/$/,"")+path,{
      headers:{Authorization:`Bearer ${secret}`},
      cache:"no-store",
      signal:AbortSignal.timeout(10000),
    });
    let res=await read(owner?"/snapshot/live/owner":"/snapshot/live");
    if(owner&&res.status===404)res=await read("/snapshot/live");
    const body=await res.json();
    if(res.ok&&body&&typeof body==="object"){
      if(!owner){
        delete body.hungerRate;
        if(body.world?.state)delete body.world.state.tools;
      }
      // Clear stale private details on sign-out, older workers or offline fallback.
      if(!owner||body.offline||!("hourlyIntention" in body))body.hourlyIntention=null;
      if(body.world?.state)delete body.world.state.hourlyPlanning;
    }
    return NextResponse.json(body,{status:res.status,headers:{"Cache-Control":"private, no-store"}});
  } catch {
    return NextResponse.json({error:"Unable to reach World Worker"},{status:502});
  }
}
