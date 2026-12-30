# Private utility rollout

Nimo can already save and request a review of a utility. This stage only binds the
private Worker Loader; the production execution flag remains off and dry-run stays on.
No new capability contract facet or action behavior is introduced by this infrastructure stage.

Before production deployment, the workflow runs fixed synthetic probes in a **remote
preview** with no D1, R2, AI, secrets, or service bindings forwarded to the loaded code.
It checks actual execution, fresh snapshots, failure handling, output size, denied
outbound requests, absent environment bindings and CPU termination. Local Miniflare
alone is not evidence of isolation. A failed probe blocks deployment.

After a passing remote preview, a separate reviewed activation must align utility
offers, execution and identity-based receipts with CAPABILITY_CONTRACT.md; test exact
revision registration, invalidation, failure, and reuse on an isolated tick. Only
then set CREATED_TOOLS_ENABLED=true and CREATED_TOOLS_DRY_RUN=false. The existing
limits remain five utilities, twenty invocation attempts per UTC day, 4,000 source
bytes, 900 output bytes, 10 ms CPU and zero subrequests. Utilities are read-only,
private, and receive only Nimo's bounded observed-world snapshot.

Rollback via the same reviewed deployment: set enabled=false and dry-run=true.
Keep data and revision history; do not reset D1. The seven fixed smoke isolates
are outside Nimo's daily ledger and consume a small part of the account's
Dynamic Workers allowance on each deployment. No model calls are made by the smoke.

## Activation

The utility capability contract uses exact ID/operation/revision evidence:
CREATED_TOOL_OK with ID means save; test:ID, register:ID, run:ID, unregister:ID
mean distinct committed operations. Existing revisions are pinned at plan
selection; a new draft binds later requirements only through its committed
save. Legacy review requests remain review-only evidence.

Terminal management options and anywhere registered invocations derive
from current observed rows and the remaining daily ledger. The decoder and
authoritative executor reject unavailable operations. Single-step utilities
are not eligible for integrated queue tails; no future invocation is
inferred from a planned test or registration. The stable cached catalogue
is intentionally broader; immediate offers and runtime validation constrain it.
