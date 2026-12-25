# Nimo's private website browser
 
At Terminal, inspect an existing website with a committed release. The contextual
workspace offers **Browse** and, after observing controls, **Interact**. This
does not publish, change the GitHub repository, open arbitrary sites, execute
created utilities, or prove the Pages deployment is live. The browser renders
the exact immutable public release commit at an isolated synthetic origin.
 
Actions are bounded batches of up to five clicks/fills/selects on observed
controls. Each call starts a fresh browser context. Per-project localStorage
(up to 16 KB, 32 keys) is restored and persisted privately across turns/releases.
Transient DOM and unsaved form field state do not survive between calls: fill
and submit in the same batch. App code must actually implement persistence; the
browser does not magically save a form. IndexedDB/cookies are not persisted.
Browser errors and missing assets appear in a private bounded result, never raw
source/data in public journal receipts. Reopen, inspect, edit, and optionally
republish to fix a defect. No additional model call is required in an actor turn.
 
The planner sees release proof, cumulative opens/uses and last used, and
remaining browser attempts. WEBSITE_OPENED verifies an entrypoint rendered;
WEBSITE_INTERACTED verifies the requested controls were operated. Neither
claims app correctness or successful application persistence. A failing,
stale or incomplete action cannot produce a verified interaction receipt.
 
## Isolation and budget
 
The separate `nimo-website-browser` service has only a Browser Run binding;
no world D1, R2, OpenAI key, or Workshop/GitHub token. It is not publicly routed.
The browser session launches with provider-latched deny-all outbound guardrails,
10-second idle lifetime, no recording, an offline fresh context, blocked service
workers/websockets/popups, and restrictive CSP. The service supplies only bounded
static GET resources from the fixed public hello-nimo repository and commit;
no redirects, credentials, remote forms, arbitrary URLs, model scripts, or network
writes. Browser content is untrusted data. The world atomically reserves at most
six attempts per UTC day before use. Each interaction has a 25-second execution
deadline after browser launch; close is attempted on every path. The provider's
Workers Free browser limit is an independent account-wide cap (10 minutes/day).
 
## Test
 
Run `npm test --prefix world-worker`, `npm run typecheck --prefix world-worker`,
and `npm run test:website-browser --prefix world-worker` with a local Chromium
(`CHROMIUM_PATH=/path/to/chromium`, or install with
`npx playwright-core install chromium --only-shell` in world-worker).
The browser tests exercise actual scripts, detect a missing release asset,
fill/click, persist a note across contexts, reject stale controls, and block
external resources. The world tests use a deterministic local service fixture.
 
## Activation, only following explicit approval
 
1. Dry-build `npx wrangler deploy --dry-run --config wrangler.browser.toml`.
2. Deploy the un-routed service and verify on a disposable staging world using
   the actual Cloudflare Browser Run binding, guardrails, release rendering,
   private storage and budget limits. Do not point staging at production D1/R2.
   If the provider rejects deny-all guardrails or offline route fulfillment,
   leave it disabled; never relax outbound isolation as a workaround.
3. Apply idempotent migration 102, add the world service binding
   `[[services]] binding = "WEBSITE_BROWSER", service = "nimo-website-browser"`,
   then set WEBSITE_BROWSER_ENABLED=true via the reviewed canonical deploy.
   Verify configuration, production D1 schema and natural activity. No Worker
   Loader, paid plan or model budget change. Roll back by setting the flag false;
   private per-project storage remains intact.
 
On 25 December 2026, the owner approved staging and conditional activation.
The actual guarded Browser Run session returned HTTP 403 for a disallowed
hostname, detected a missing script, performed a fill and click, and recovered
the saved synthetic note in a fresh context. The un-routed browser service
was deployed and exercised via a temporary authenticated staging service
binding: the real pollinator release returned 200 with five visible controls
and missing script.js/style.css diagnostics. A Worker fetch compatibility
difference was fixed using manual redirects (3xx is rejected, never followed).
The temporary staging caller was deleted, and the browser service remains
un-routed with only its Browser Run binding. The activation config now includes
the binding and flag, gated on migration 102 and passing CI. No live world
changes are implied until the canonical deployment is verified.
