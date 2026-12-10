import {NextRequest,NextResponse} from "next/server";

export const dynamic="force-dynamic";

export async function GET(request:NextRequest){
  if(process.env.VERCEL_ENV==="production")return new Response("Not found",{status:404});
  const pose=request.nextUrl.searchParams.get("pose")??"idle";
  const endpoint=new URL("https://nimo-animation-preview.moamrr.workers.dev/snapshot");
  endpoint.searchParams.set("pose",pose);
  try{
    const upstream=await fetch(endpoint,{cache:"no-store",signal:AbortSignal.timeout(8000)});
    return new Response(await upstream.text(),{status:upstream.status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
  }catch{
    return NextResponse.json({error:"Animation preview Worker unavailable."},{status:502});
  }
}
