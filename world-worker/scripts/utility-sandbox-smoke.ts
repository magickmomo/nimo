// Trusted fixed probes only. This preview has no production data, AI, or service bindings.
import { sandboxRun, type UtilityLoader, type WorldApiSnapshot } from "../src/created-tools";

const snapshot: WorldApiSnapshot = {
  version: 1, time: "2026-12-30T00:00:00.000Z",
  self: { fullness: 75, position: { x: 1, y: 1 } },
  inventory: { capacity: 9, used: 0, items: [] },
  garden: [{ id: "plot-a", stage: "empty", crop: null }],
  trees: [], coins: null,
};
async function rejects(run: () => Promise<unknown>): Promise<boolean> {
  try { await run(); return false; } catch { return true; }
}
export default {
  async fetch(request: Request, env: { UTILITY_LOADER: UtilityLoader }): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/health") return new Response("ready");
    if (path !== "/smoke" || request.method !== "POST") return new Response("Not found", { status: 404 });
    const loader = env.UTILITY_LOADER;
    const results: Record<string, boolean> = {};
    try {
      const source = 'export default world => ({empty:world.garden().filter(p=>p.stage==="empty").length})';
      results.snapshot = await sandboxRun(loader, source, snapshot) === '{"empty":1}';
      results.freshSnapshot = await sandboxRun(loader, source, {...snapshot, garden: []}) === '{"empty":0}';
      results.oversized = await rejects(() => sandboxRun(loader, 'export default () => "x".repeat(901)', snapshot));
      results.async = await rejects(() => sandboxRun(loader, 'export default async () => 1', snapshot));
      results.exception = await rejects(() => sandboxRun(loader, 'export default () => { throw Error("probe"); }', snapshot));
      // This code is fixed and deliberately probes an empty environment and denied egress.
      const isolated = loader.load({
        compatibilityDate: "2026-10-01", mainModule: "index.js",
        modules: {"index.js": `export default {async fetch(request, env){
          let blocked=false;
          try { await fetch("https://example.com"); } catch { blocked=true; }
          return Response.json({blocked, emptyEnv:Object.keys(env).length===0});
        }}`},
        globalOutbound: null, limits: {cpuMs: 10, subRequests: 0},
      });
      const isolation = await isolated.getEntrypoint().fetch(new Request("https://utility.internal/probe"));
      if (isolation.ok) {
        const proof = await isolation.json() as {blocked?: boolean; emptyEnv?: boolean};
        results.outboundBlocked = proof.blocked === true;
        results.noBindings = proof.emptyEnv === true;
      }
      results.cpuBound = await rejects(() => sandboxRun(loader, 'export default () => { for (;;) {} }', snapshot));
    } catch {
      // Never show source, credentials, or remote error bodies.
      results.completed = false;
    }
    const expected = ["snapshot", "freshSnapshot", "oversized", "async", "exception", "outboundBlocked", "noBindings", "cpuBound"];
    const ok = expected.every(key => results[key] === true) && results.completed !== false;
    return Response.json({ok, results}, {status: ok ? 200 : 500});
  },
};
