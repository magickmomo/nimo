import {NextRequest,NextResponse} from "next/server";
import {hasOwnerSession} from "../../../../../lib/world-owner-session";
import {isCharacterPreview} from "../../../../../lib/character-preview-server";
export const dynamic="force-dynamic";
async function proxy(req:NextRequest){
  const headers={"Cache-Control":"private, no-store"};
  if(!await hasOwnerSession(req))return NextResponse.json({error:"Owner sign-in required"},{status:401,headers});
  if(isCharacterPreview())return NextResponse.json({error:"Preview data is kept in this browser only"},{status:409,headers});
  // Reject cross-origin writes even if an owner cookie accompanies them.
  if(req.method==="POST"&&req.headers.get("origin")!==req.nextUrl.origin)return NextResponse.json({error:"Invalid origin"},{status:403,headers});
  const base=process.env.WORLD_WORKER_URL,secret=process.env.WORLD_INTERNAL_SECRET;
  if(!base||!secret)return NextResponse.json({error:"Appearance service unavailable"},{status:503,headers});
  try{
    const body=req.method==="POST"?await req.text():undefined;
    if(body&&body.length>4096)return NextResponse.json({error:"Request too large"},{status:413,headers});
    const res=await fetch(base.replace(/\/$/,"")+"/character-appearance/owner",{method:req.method,body,headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},cache:"no-store",signal:AbortSignal.timeout(8000)});
    return NextResponse.json(await res.json(),{status:res.status,headers});
  }catch{return NextResponse.json({error:"Appearance service unavailable"},{status:503,headers});}
}
export const GET=proxy;export const POST=proxy;
