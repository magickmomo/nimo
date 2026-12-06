import {isHostedWorld005} from "../preview-mode";
import {demoSnapshots} from "../scripted-demo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  if(isHostedWorld005()) return Response.json(demoSnapshots()[0],{headers:{"Cache-Control":"no-store"}});
  // No default/fallback to production. The preview server must be explicitly enabled.
  if (process.env.WORLD_005_LOCAL_VIEWER !== "1")
    return Response.json({error:"Local World 005 preview isn't enabled."},{status:404});
  try {
    const upstream = await fetch("http://127.0.0.1:8787/snapshot", {cache:"no-store",signal:AbortSignal.timeout(3000)});
    if(!upstream.ok) throw new Error("Preview unavailable");
    const snapshot = await upstream.json();
    if(snapshot?.world!=="005") throw new Error("Unexpected server");
    return Response.json(snapshot,{headers:{"Cache-Control":"no-store"}});
  } catch {
    return Response.json({error:"Start the isolated World 005 Worker locally."},{status:503});
  }
}
