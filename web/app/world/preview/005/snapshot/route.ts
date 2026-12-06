import {isHostedWorld005} from "../preview-mode";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const hosted=isHostedWorld005();
  if (!hosted && process.env.WORLD_005_LOCAL_VIEWER !== "1")
    return Response.json({error:"Local World 005 preview isn't enabled."},{status:404});
  try {
    const upstream = await fetch(hosted ? "https://nimo-world-005-preview.moamrr.workers.dev/snapshot" : "http://127.0.0.1:8787/snapshot", {cache:"no-store",signal:AbortSignal.timeout(3000)});
    if(!upstream.ok) throw new Error("Preview unavailable");
    const snapshot = await upstream.json();
    if(snapshot?.world!=="005" || snapshot?.size!==6) throw new Error("Unexpected server");
    return Response.json(snapshot,{headers:{"Cache-Control":"no-store"}});
  } catch {
    return Response.json({error:"The World 005 server is unavailable."},{status:503});
  }
}
