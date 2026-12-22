import {NextRequest,NextResponse} from "next/server";
import {hasOwnerSession} from "../../../../lib/world-owner-session";

export const dynamic="force-dynamic";

export async function GET(request:NextRequest){
  const headers={"Cache-Control":"private, no-store"};
  if(!await hasOwnerSession(request))return NextResponse.json({error:"Owner access required"},{status:401,headers});
  const worker=process.env.WORLD_WORKER_URL,secret=process.env.WORLD_INTERNAL_SECRET;
  if(!worker||!secret)return NextResponse.json({error:"Website catalogue unavailable"},{status:503,headers});
  try{
    const response=await fetch(worker.replace(/\/$/,"")+"/websites",{
      headers:{Authorization:"Bearer "+secret},cache:"no-store",signal:AbortSignal.timeout(15000)
    });
    if(!response.ok)return NextResponse.json({error:"Website catalogue unavailable"},{status:response.status,headers});
    return NextResponse.json(await response.json(),{headers});
  }catch{return NextResponse.json({error:"Website catalogue unavailable"},{status:502,headers});}
}
