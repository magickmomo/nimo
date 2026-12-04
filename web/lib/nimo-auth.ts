import type { NextRequest } from "next/server";

const names = new Set(["__Secure-nimo_auth.session_token", "__Secure-nimo_auth.dont_remember"]);
export const authReady = () => Boolean(process.env.NIMO_AUTH_WORKER_URL && (process.env.NIMO_AUTH_PROXY_SECRET?.length ?? 0) >= 32);

export function nimoAuthCookies(request: {cookies: Pick<NextRequest["cookies"], "get" | "getAll" | "has">}) {
  return request.cookies.getAll().filter(({name}) => names.has(name))
    .map(({name, value}) => name + "=" + encodeURIComponent(value)).join("; ");
}

export async function requestAuth(request: {cookies: Pick<NextRequest["cookies"], "get" | "getAll" | "has">}, path: string, body?: string) {
  if (!authReady()) throw new Error("Account service is not configured");
  const base = new URL(process.env.NIMO_AUTH_WORKER_URL!);
  if (base.protocol !== "https:" && (process.env.NODE_ENV === "production" || base.hostname !== "127.0.0.1")) {
    throw new Error("Invalid account service URL");
  }
  const headers = new Headers({"x-nimo-auth-proxy": process.env.NIMO_AUTH_PROXY_SECRET!});
  const cookie = nimoAuthCookies(request);
  if (cookie) headers.set("cookie", cookie);
  if (body !== undefined) headers.set("content-type", "application/json");
  return fetch(new URL(path, base), {
    method: body === undefined ? "GET" : "POST", headers, body,
    cache:"no-store", redirect:"error", signal:AbortSignal.timeout(5000),
  });
}

export async function hasBetterAuthOwnerSession(request: {cookies: Pick<NextRequest["cookies"], "get" | "getAll" | "has">}) {
  if (!authReady() || !request.cookies.has("__Secure-nimo_auth.session_token")) return false;
  try {
    const result = await requestAuth(request, "/api/auth/get-session");
    return result.ok && (await result.json() as {authenticated?:boolean}).authenticated === true;
  } catch { return false; }
}
