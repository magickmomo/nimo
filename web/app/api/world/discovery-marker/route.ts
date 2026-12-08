import {NextRequest,NextResponse} from "next/server";
import {hasOwnerSession} from "../../../../lib/world-owner-session";

export const dynamic="force-dynamic";
async function ownerMarker(req:NextRequest){
  const headers={"Cache-Control":"private, no-store"};
  if(!await hasOwnerSession(req))return NextResponse.json({error:"Owner login required"},{status:401,headers});
  const url=process.env.WORLD_WORKER_URL;
  const secret=process.env.WORLD_INTERNAL_SECRET;
  if(!url||!secret)return NextResponse.json({error:"Worker not configured"},{status:503,headers});
  try{
    const response=await fetch(url.replace(/\/$/,"")+"/discovery-marker",{
      method:req.method,headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},
      ...(req.method==="POST"?{body:JSON.stringify(await req.json().catch(()=>null))}:{}),
      cache:"no-store",signal:AbortSignal.timeout(10_000),
    });
    return NextResponse.json(await response.json(),{status:response.status,headers});
  }catch{return NextResponse.json({error:"Discovery marker unavailable"},{status:502,headers});}
}
export const GET=ownerMarker;
export const POST=ownerMarker;
