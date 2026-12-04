import { betterAuth } from "better-auth";
import { hashPassword } from "better-auth/crypto";

interface Env {
  DB: D1Database;
  BETTER_AUTH_SECRET: string;
  NIMO_AUTH_PROXY_SECRET: string;
  LOGIN_LIMIT: RateLimit;
  GLOBAL_LOGIN_LIMIT: RateLimit;
}

const internalOrigin = "https://auth.nimo.internal";
const ownerId = "nimo-owner";
const routes = new Map([
  ["/api/auth/sign-in/email", "POST"],
  ["/api/auth/sign-out", "POST"],
  ["/api/auth/get-session", "GET"],
  ["/api/auth/setup", "POST"],
  ["/api/auth/setup-status", "GET"],
]);

function json(value: unknown, status = 200) {
  return Response.json(value, {status, headers: {"Cache-Control": "private, no-store"}});
}

function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let delta = 0;
  for (let i = 0; i < a.length; i++) delta |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return delta === 0;
}

function createAuth(env: Env) {
  return betterAuth({
    database: env.DB,
    baseURL: internalOrigin,
    secret: env.BETTER_AUTH_SECRET,
    appName: "Nimo",
    advanced: {cookiePrefix: "nimo_auth", useSecureCookies: true},
    emailAndPassword: {enabled: true, disableSignUp: true, minPasswordLength: 12, revokeSessionsOnPasswordReset: true},
    user: {additionalFields: {role: {type: "string", defaultValue: "user", input: false}}},
    session: {expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24, cookieCache: {enabled: false}},
    // The Worker has no public auth entry point. Rate limiting below runs before expensive hashing.
    rateLimit: {enabled: false},
  });
}

async function exists(env: Env) {
  return Boolean(await env.DB.prepare('SELECT id FROM "user" WHERE id = ?').bind(ownerId).first());
}

export default {
  async fetch(request: Request, env: Env) {
    const path = new URL(request.url).pathname;
    if (path === "/health" && request.method === "GET") {
      if ((env.NIMO_AUTH_PROXY_SECRET?.length ?? 0) < 32 || (env.BETTER_AUTH_SECRET?.length ?? 0) < 32) return json({ready:false}, 503);
      try { await exists(env); return json({ready:true}); } catch { return json({ready:false}, 503); }
    }
    if ((env.NIMO_AUTH_PROXY_SECRET?.length ?? 0) < 32 || (env.BETTER_AUTH_SECRET?.length ?? 0) < 32 ||
        !sameSecret(request.headers.get("x-nimo-auth-proxy") ?? "", env.NIMO_AUTH_PROXY_SECRET)) return json({error:"Not found"}, 404);
    if (routes.get(path) !== request.method) return json({error:"Not found"}, 404);

    try {
      if (path === "/api/auth/setup-status") return json({canSetUp: !(await exists(env))});
      const headers = new Headers();
      const cookie = request.headers.get("cookie");
      if (cookie) headers.set("cookie", cookie);
      let body: string | undefined;
      if (request.method === "POST") {
        const raw = await request.text();
        if (raw.length > 4096) return json({error:"Request too large"}, 413);
        headers.set("origin", internalOrigin);
        headers.set("content-type", "application/json");
        body = raw || "{}";
      }
      if (path === "/api/auth/setup" || path === "/api/auth/sign-in/email") {
        const input = JSON.parse(body!) as {email?: unknown; password?: unknown} | null;
        const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
        const password = typeof input?.password === "string" ? input.password : "";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({error:"Enter a valid email address"}, 400);
        const [global, perEmail] = await Promise.all([
          env.GLOBAL_LOGIN_LIMIT.limit({key: "login"}),
          env.LOGIN_LIMIT.limit({key: email}),
        ]);
        if (!global.success || !perEmail.success) return json({error:"Too many attempts. Try again in a minute."}, 429);
        if (path === "/api/auth/setup") {
          if (password.length < 12 || password.length > 128) return json({error:"Use a password of 12 to 128 characters"}, 400);
          if (await exists(env)) return json({error:"The administrator has already been set up"}, 409);
          const now = new Date().toISOString();
          const hash = await hashPassword(password);
          // D1 batches are atomic. A fixed primary key prevents concurrent setup from creating a second administrator.
          try {
            await env.DB.batch([
              env.DB.prepare('INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, ?, ?, ?)')
                .bind(ownerId, "Nimo owner", email, now, now, "admin"),
              env.DB.prepare('INSERT INTO account (id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
                .bind(crypto.randomUUID(), ownerId, "credential", ownerId, hash, now, now),
            ]);
          } catch (error) {
            if (await exists(env)) return json({error:"The administrator has already been set up"}, 409);
            throw error;
          }
        }
        body = JSON.stringify({email, password});
        if (path === "/api/auth/setup") return json({created:true}, 201);
      }
      const auth = createAuth(env);
      const result = await auth.handler(new Request(internalOrigin + path, {method:request.method, headers, body}));
      const outgoing = new Headers(result.headers);
      outgoing.delete("access-control-allow-origin");
      outgoing.delete("access-control-allow-credentials");
      outgoing.set("Cache-Control", "private, no-store");
      if (path === "/api/auth/get-session" || path === "/api/auth/sign-in/email") {
        // Do not forward Better Auth's raw session token in the JSON body. Cookies stay HTTP-only.
        if (!result.ok) return new Response(result.body, {status:result.status, headers:outgoing});
        const data = await result.json() as {user?: {id?:string; role?:string}} | null;
        outgoing.delete("content-length");
        return new Response(JSON.stringify({authenticated:data?.user?.id === ownerId && data.user.role === "admin"}), {
          status:result.status, headers:outgoing,
        });
      }
      return new Response(result.body, {status:result.status, headers:outgoing});
    } catch (error) {
      if (error instanceof SyntaxError) return json({error:"Invalid request"}, 400);
      return json({error:"Account service unavailable"}, 503);
    }
  },
};
