import {NextRequest,NextResponse} from "next/server";
import {hasOwnerSession} from "../../../../lib/world-owner-session";
export const dynamic="force-dynamic";
export async function GET(req:NextRequest){
 const headers={"Cache-Control":"private, no-store"};
 if(!(await hasOwnerSession(req)))return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 const url=process.env.WORLD_WORKER_URL,secret=process.env.WORLD_INTERNAL_SECRET;
 if(!url||!secret)return NextResponse.json({error:"World Worker not configured"},{status:503,headers});
 try{
  const res=await fetch(url.replace(/\/$/,"")+"/action-queue",{headers:{Authorization:"Bearer "+secret},cache:"no-store",signal:AbortSignal.timeout(10000)});
  return NextResponse.json(await res.json(),{status:res.status,headers});
 }catch{return NextResponse.json({error:"Action queue unavailable"},{status:502,headers});}
}
