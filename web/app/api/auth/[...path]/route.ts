import { NextRequest, NextResponse } from "next/server";
import { authReady, requestAuth } from "../../../../lib/nimo-auth";
import { createHash, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";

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

function setupCode() {
  // Vercel production never provisions accounts, even if a setup code was left configured.
  if ((process.env.VERCEL === "1" || process.env.VERCEL_ENV) && process.env.VERCEL_ENV !== "preview") return null;
  const code = process.env.NIMO_ADMIN_SETUP_CODE;
  return code && /^[A-Za-z0-9_-]{32,128}$/.test(code) ? code : null;
}

function validCode(input: unknown, expected: string) {
  if (typeof input !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(input)) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(input), digest(expected));
}

async function relay(req: NextRequest, context: Context) {
  const path = (await context.params).path.join("/");
  const post = req.method === "POST";
  if (!(post ? postRoutes : getRoutes).has(path)) return error("Not found", 404);
  if (!authReady()) return error("Account service is not configured", 503);
  if (post && !sameOrigin(req)) return error("Invalid origin", 403);
  const code = path === "setup" || path === "setup-status" ? setupCode() : null;
  if (!code && path === "setup-status") {
    return NextResponse.json({canSetUp:false}, {headers:cache});
  }
  if (!code && path === "setup") return error("Administrator setup is not enabled", 403);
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
    if (path === "setup") {
      let input: {code?: unknown; email?: unknown; password?: unknown} | null;
      try { input = JSON.parse(body ?? "{}"); }
      catch { return error("Invalid request", 400); }
      if (!code || !validCode(input?.code, code)) return error("Invalid setup code", 403);
      // The browser-supplied secret never leaves this server. The Worker enforces one owner atomically.
      body = JSON.stringify({email:input?.email, password:input?.password});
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
