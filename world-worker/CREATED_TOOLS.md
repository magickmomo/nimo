# Nimo-created tools (experimental)

Execution is disabled by default. The independent CREATED_TOOLS_DRY_RUN flag lets Nimo save a private draft and request a test beside the Terminal. It records tool ID and revision, does not read or run the source when testing, and never marks a test as passed. Registration and invocation are unavailable in this mode, even if a loader is attached. Turn off dry-run mode before enabling hosted execution. Hosted execution additionally requires CREATED_TOOLS_ENABLED=true and a UTILITY_LOADER binding. The Terminal is the authoring location; registered tools can be invoked anywhere. No additional model call is needed. Do not activate until a non-production Worker Loader smoke test and deployment review pass.

World API v1 exposes current fullness/position, inventory, visible allotment plots, last inspected fruit trees, last-known coins (if inspected), and current time; all data is copied, not a database connection. The output is untrusted data. No private messages, memory archive, owner credentials, bindings, network, or world writes. Unknown information stays unknown.

Lifecycle: manage_tool save (creates/updates a draft); test (run against current snapshot); register (only tested revision); run_tool (registered only); unregister (retain draft). Save invalidates prior test/registration. Maximum five tools, 4 KB source, 900 bytes JSON output, 20 sandbox executions per UTC day including failed tests. Worker Loader receives a 10 ms CPU cap and zero subrequests. Its actual billing, isolation and limits must be verified in staging before activation. Test loader is a local stub, not a security sandbox.

Staging setup: apply 099_created_tools.sql to isolated D1; configure [[worker_loaders]] with binding = "UTILITY_LOADER"; enable flag only in staging. Verify the supported Wrangler version and paid-plan requirements, actual infinite-loop termination, blocked fetch, no bindings, and bounded output. Verify representative off/on decision requests and token counts. No production deployment or UI in this PR.

Example utility (fixture, not installed for Nimo):

```js
export default function run(world) {
  return { dry:world.garden().filter(p=>p.stage==="dry").map(p=>p.id), free:world.inventory().capacity-world.inventory().used };
}
```
