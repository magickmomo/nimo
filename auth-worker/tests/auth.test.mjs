import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";

test("D1 bootstraps only one owner, sets an HTTP-only session, and revokes it on logout", async () => {
  const proxy = "development-only-proxy-secret-aaaaaaaaaaaaaaaaaaaa";
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules:true, scriptPath:"dist/index.js", compatibilityDate:"2026-12-04", compatibilityFlags:["nodejs_compat"],
    d1Databases:["DB"], bindings:{NIMO_AUTH_PROXY_SECRET:proxy, BETTER_AUTH_SECRET:"development-only-session-secret-bbbbbbbbbbbbbbbbbbbbb"},
    ratelimits:{
      LOGIN_LIMIT:{namespace_id:"1001",simple:{limit:8,period:60}},
      GLOBAL_LOGIN_LIMIT:{namespace_id:"1002",simple:{limit:60,period:60}},
    },
  }));
  try {
    const db = await mf.getD1Database("DB");
    await db.batch(readFileSync(new URL("../migrations/0001_better_auth.sql",import.meta.url),"utf8")
      .split(";").filter(sql=>sql.trim()).map(sql=>db.prepare(sql)));
    const call = (path, body, cookie, secret = proxy) => mf.dispatchFetch("https://worker.example" + path, {
      method:body===undefined?"GET":"POST",
      headers:{"Content-Type":"application/json", ...(secret?{"x-nimo-auth-proxy":secret}:{}), ...(cookie?{cookie}:{})},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),
    });
    const creds = {email:"owner@example.com", password:"fixture-password-123456"};
    assert.equal((await call("/health")).status,200);
    assert.equal((await call("/api/auth/setup",creds,null,"")).status,404);
    assert.equal((await call("/api/auth/sign-up/email",creds)).status,404);
    assert.deepEqual(await (await call("/api/auth/setup-status")).json(),{canSetUp:true});
    const result = await Promise.all([call("/api/auth/setup",creds),call("/api/auth/setup",creds)]);
    assert.deepEqual(result.map(r=>r.status).sort(),[201,409]);
    assert.deepEqual(await (await call("/api/auth/setup-status")).json(),{canSetUp:false});
    assert.equal((await call("/api/auth/sign-in/email",{...creds,password:"wrong-password"})).status,401);
    const login = await call("/api/auth/sign-in/email",creds);
    assert.equal(login.status,200,await login.clone().text());
    assert.deepEqual(await login.json(),{authenticated:true});
    const token = login.headers.getSetCookie().find(s=>s.startsWith("__Secure-nimo_auth.session_token="));
    assert.match(token,/HttpOnly/i);
    assert.match(token,/Secure/i);
    assert.match(token,/SameSite=Lax/i);
    const cookie = token.split(";")[0];
    assert.deepEqual(await (await call("/api/auth/get-session",undefined,cookie)).json(),{authenticated:true});
    assert.deepEqual(await (await call("/api/auth/get-session",undefined,cookie+"invalid")).json(),{authenticated:false});
    assert.equal((await call("/api/auth/sign-out",{},cookie)).status,200);
    assert.deepEqual(await (await call("/api/auth/get-session",undefined,cookie)).json(),{authenticated:false});
  } finally {await mf.dispose();}
});
