import { NextRequest, NextResponse } from "next/server";
import { authReady, requestAuth } from "../../../../lib/nimo-auth";
import { hasLegacyOwnerSession } from "../../../../lib/world-owner-session";

const cache = {"Cache-Control": "private, no-store"};
const getRoutes = new Set(["setup-status", "get-session"]);
const postRoutes = new Set(["setup", "sign-in/email", "sign-out"]);
type Context = {params: Promise<{path:string[]}>};

function error(message: string, status: number) {
  return NextResponse.json({error: message}, {status, headers:cache});
}

function sameOrigin(req: NextRequest) {
  const host = req.headers.get("host");
  const origin = req.headers.get("origin");
  if (!host || !origin || req.headers.get("sec-fetch-site") === "cross-site") return false;
  // Next normalizes loopback hostnames in nextUrl; browsers send the actual Host.
  // On Vercel the browser-facing connection is HTTPS even if the internal hop is not.
  const protocol = process.env.VERCEL === "1" ? "https:" : req.nextUrl.protocol;
  try {
    const expected = new URL(protocol + "//" + host);
    return origin === expected.origin && expected.host.toLowerCase() === host.toLowerCase();
  } catch { return false; }
}

async function relay(req: NextRequest, context: Context) {
  const path = (await context.params).path.join("/");
  const post = req.method === "POST";
  if (!(post ? postRoutes : getRoutes).has(path)) return error("Not found", 404);
  if (!authReady()) return error("Account service is not configured", 503);
  if (post && !sameOrigin(req)) return error("Invalid origin", 403);
  if ((path === "setup" || path === "setup-status") && !await hasLegacyOwnerSession(req)) {
    return error("Unlock with the existing owner token first", 403);
  }
  if (post && !req.headers.get("content-type")?.startsWith("application/json")) return error("Expected JSON", 415);
  try {
    // Limit the browser request before sending it to the Worker.
    let body: string | undefined;
    if (post) {
      const parts: Uint8Array[] = [];
      let total = 0;
      const reader = req.body?.getReader();
      for (;;) {
        const next = await reader?.read();
        if (!next || next.done) break;
        if ((total += next.value.byteLength) > 4096) {
          await reader?.cancel();
          return error("Request too large", 413);
        }
        parts.push(next.value);
      }
      const decoder = new TextDecoder();
      body = parts.map(part=>decoder.decode(part,{stream:true})).join("") + decoder.decode() || "{}";
    }
    const upstream = await requestAuth(req, "/api/auth/" + path, body);
    const responseHeaders = new Headers(cache);
    responseHeaders.set("Content-Type", upstream.headers.get("content-type") || "application/json");
    for (const cookie of upstream.headers.getSetCookie()) responseHeaders.append("Set-Cookie", cookie);
    return new NextResponse(upstream.body, {status:upstream.status, headers:responseHeaders});
  } catch {return error("Account service unavailable", 503);}
}

export const GET = relay;
export const POST = relay;
