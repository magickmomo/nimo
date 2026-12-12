import { NextRequest, NextResponse } from "next/server";

export const dynamic="force-dynamic";

/** Time-filtered historical journal proxy. Only public world events are returned. */
export async function GET(req:NextRequest) {
  const worker=process.env.WORLD_WORKER_URL;
  const secret=process.env.WORLD_INTERNAL_SECRET;
  if(!worker||!secret)
    return NextResponse.json({error:"World Worker is not configured"},{status:503});
  const parameters=req.nextUrl.searchParams;
  const view=parameters.get("view");
  if(view!==null&&view!=="writing")return NextResponse.json({error:"Invalid journal view"},{status:400});
  const window=parameters.get("window")??"1h";
  if(!["1h","6h","24h","all"].includes(window))
    return NextResponse.json({error:"Invalid journal range"},{status:400});
  // Preview-only bridge until the matching Worker version is deployed.\n  const previewWriting=view==="writing"&&process.env.VERCEL_ENV==="preview";\n  const args=new URLSearchParams({window:previewWriting?"all":window});
  if(view)args.set("view",view);
  for(const key of ["before","until"]){
    const value=parameters.get(key);
    if(value!==null)args.set(key,value);
  }
  try{
    const res=await fetch(worker.replace(/\/$/,"")+"/journal?"+args.toString(),{
      headers:{Authorization:"Bearer "+secret},cache:"no-store",signal:AbortSignal.timeout(10000),
    });
    const payload=await res.json();
    if(view==="writing"&&res.ok&&payload?.view!=="writing"){
      if(!previewWriting||!Array.isArray(payload?.events))
        return NextResponse.json({error:"Nimo’s journal is temporarily unavailable"},{status:503});
      const entries=payload.events.filter((event:{kind:string;action:string})=>event.kind==="thought"&&event.action==="WRITE_JOURNAL")
        .map(({id,created_at,content}:{id:number;created_at:string;content:string})=>({id,created_at,content}));
      return NextResponse.json({view:"writing",entries,hasMore:payload.hasMore,
        nextCursor:payload.nextCursor,until:payload.until},{headers:{"Cache-Control":"no-store"}});
    }
    return NextResponse.json(payload,{status:res.status,headers:{"Cache-Control":"no-store"}});
  }catch{
    return NextResponse.json({error:"Unable to retrieve journal history"},{status:502});
  }
}
