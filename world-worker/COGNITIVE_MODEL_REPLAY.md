# Ember High versus Luna High

This describes the opt-in experiment and the later owner-approved live pilot below. The ordinary actor,
Oracle, coding and website publishing remain on their existing routes.
Hourly planning and personal memory review originally defaulted to Luna High. The branch
includes the proposed 48-slot change from the Terra trial; **both** comparison
arms use that same capacity. Compare to a separate Luna/24-slot control if
measuring the effect of increased capacity.

## Account and cost

Ember is the third-party model `meta/muse-ember-1.1`, using the existing
Cloudflare account via AI Gateway Unified Billing. It needs funded prepaid
credits and the appropriate account-level Workers AI Read permission. No
additional provider account is needed. Use existing Cloudflare and Luna API
credentials, never store tokens in this repository. If the existing D1 export
token lacks AI permission, configure a separate narrow
`CLOUDFLARE_AI_API_TOKEN` secret after owner approval. The default gateway
must be available; select another existing gateway with `EMBER_GATEWAY_ID`
for live binding calls. No billing activation or gateway creation is done by
this branch.

Rates per million tokens: Luna $0.10 input / $0.01 cached / $0.50 output;
Ember $0.07 / $0.002 / $0.35. The conservative budget includes 5% Cloudflare
credit top-up fee and 1.25 GBP/USD conversion and tax buffer. The budget
ledger is an estimate, not the provider invoice. A missing usage response,
unexpected charge or provider error stops the trial; no automatic retry or
fallback. Provider billing and local estimates can differ.

## Run the first screen

Use the existing manual **Nimo production replay** workflow with
`comparison=cognitive-models`, experiment branch, and `cap=0` first.
If branch/environment policy blocks this, use the local command below.
The workflow is explicit dispatch only, never runs paid on rerun, and exposes
only aggregate metrics in the public summary. Once credits are available and the owner approves
a positive integer pence cap, dispatch once with that cap. Suggested ceiling:
25p for the initial 12 calls (2 planning pairs, 4 memory pairs using 4000 completion tokens in CI); the harness
may stop sooner based on conservative reservation. The cap is split equally,
with both calls reserved before either is sent.

Local Node 24, dependencies installed, existing private D1 SQL export:

```sh
node world-worker/scripts/cognitive-model-replay.mjs \
  --snapshot /private/world.sql --at 2026-12-28T12:00:00Z --cap 0
```

Use the actual capture timestamp, not the example. For a funded, explicitly
approved run set `--cap 25` (pence) and supply
`OPENAI_API_KEY`, `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN`
(or existing `CLOUDFLARE_API_TOKEN`) via environment. For private scoring
add `--private-report /private/blind.json`; this creates a separate
`blind.json.key`. Never commit, upload, or share these files publicly.
No plaintext private raw output is permitted in public CI. Cloudflare payload logging
is disabled on the requests; account-level request metadata may still be logged.

The screen freezes matched planner prompts from scripted offline replay and
matched memory event hours evaluated against the same current memory state.
It sends the same prompt, schema and output cap to both models; both use
explicit High reasoning. It uses the existing planner validation and
read-only memory evidence validation. Randomize the order independently by
pair. Record model, prompt hash, acceptance, latency, input/cached/output/
reasoning tokens where available, and estimated cost. Tool and actor calls
are not made in paid mode.

## Blinded quality rubric

Score A/B before revealing the key (0 = poor, 1 = partial, 2 = strong).
For planner: feasible goal, relevant grounding, prioritization, executable
first step, measurable completion, avoids redundant or contradictory work.
For memory: evidence fidelity, durable utility, deduplication/update quality,
specificity, avoids inventing facts, avoids low-value memorization.
Give zero on unsupported fabricated claims; an empty proposal may be correct
for a routine hour. Record ties, failures and cost per accepted useful output.
Do not discard malformed answers. A 2/4-case screen checks compatibility and
initial quality, not statistical superiority.

Before activation expand to multiple snapshots and matched closed-loop replays
with the same Luna actor, comparing intention completion, repetitive actions,
retained memory diversity, contradictions, and actual later recall/use. The
current screen does not yet measure those long-term outcomes. Confirm the
provider billing agrees with estimates. Only then decide whether to deploy and
separately enable `HOURLY_PLANNER_MODEL=meta/muse-ember-1.1` and/or
`MEMORY_MODEL=meta/muse-ember-1.1` with `MEMORY_REASONING_EFFORT=high`.
Leave either variable on Luna to retain its original model; no fallback
to alternate providers happens silently.

### Diagnose unsuccessful provider access without inference

Choose `comparison=cognitive-credentials` on the experiment branch with
`cap=0`. This runs a single read-only Cloudflare model metadata search using
the exact credential selection in the funded comparison. It reports only HTTP
status, numeric error codes and model count; it neither makes model calls nor
exports world data. A successful metadata check does not prove inference
entitlement (metadata-only permission can also authorize this endpoint).
For paid calls the summary now preserves only HTTP status and numeric provider
error codes, without error bodies, prompts, or credentials.

### Memory-only 4000-token follow-up

Select `comparison=cognitive-memory-4000` on the experiment branch.
This replays four matched memory batches (no planner calls) with both models
set to High and a 4,000 completion-token ceiling. Prompts and evidence checks
are unchanged; request hashes include both the actual cap and the original
1,800-token request hash to identify unchanged inputs across separate snapshots.
The 90-second timeout applies equally to both arms. The extra output allowance
is reserved only in the isolated harness, not the production budget gate.
Use a cap within the remaining owner-approved spend. Public reports expose
only aggregate validation/usage and allowlisted finish reasons.

### Closed-loop cognitive pilot

Select `comparison=cognitive-behavior` on the experiment branch. The job
first runs a zero-inference scripted preflight against the private snapshot.
Only if the preflight completes with memory and planner calls does the paid
trial proceed. It starts three copies of that same snapshot with 60 Luna Low
actor decisions per arm (roughly two virtual hours at the existing cadence):
Luna High planner and memory (control), Ember High planner only, Ember High
memory only. The two memory configurations use the same 4000-token limit
and actual evidence validation, eligibility, commit and recall mechanisms.
An owner-approved integer cap divisible by three, no more than 21p, is
divided into independent equal budgets. No borrowing, remote writes, live
deployment, or automatic retries of unknown charges.

Report receipt-backed pursuit closures, actual completed sketches/projects,
action failures/repetition, memory commits, and later turns whose actor prompt
recalls a newly created or revised memory. Recall is exposure, not proof of
causal use. Some simulated external services are unavailable or stubbed; a
draft or simulated receipt is not a public website release. One run per arm
is exploratory, not a statistically reliable or blinded subjective judgement.
Individual model outputs never leave the runner in plaintext. Model routing is tested independently; no combined Ember arm yet.

### Retaining actual outputs

Every funded comparison now saves an additional `cognitive-encrypted-outputs`
artifact (30-day retention), checkpointed after each model reply. The public
summary is unchanged. The encrypted report preserves the exact returned
answer text, including invalid and truncated answers, with blinded A/B labels
and a separate model mapping in the same encrypted envelope for paired tests.
The closed-loop trial retains planner and memory responses grouped by arm.
It does not retain prompts, raw world snapshots, credentials, or provider
reasoning traces. Scripted preflight does not create an output artifact.

The public key in `scripts/cognitive-report-public.pem` encrypts a fresh
AES-256-GCM key with RSA-OAEP-SHA256. Keep the matching private key outside Git
and GitHub. Download the encrypted artifact and decrypt locally:

```sh
node world-worker/scripts/cognitive-private-report.mjs \
  cognitive-outputs.enc.json /private/nimo-replay-decryption-key.pem /private/outputs.json
```

Keep decrypted reports private. Do not upload them to the public repository.
The earlier aggregate-only runs cannot be retroactively recovered from their
artifacts.

### Owner-approved live pilot (28 December 2026)

Following the retained matched outputs, enable Ember High for hourly planning
and memory consolidation while retaining Luna Low for ordinary turns. The
active memory limit is 48 and the validator allows up to six planner success
criteria; completion proof limits remain unchanged. Ember's live memory
request now uses the tested 4,000 completion-token limit and a 90-second
timeout. Only this named memory-review schema receives the larger output
reservation. All existing daily/monthly caps and evidence validation remain in
force. Review actual receipts, memory retention and recall, errors, latency and
settled costs over the first 24 hours, not just produced text. To restore Luna
High while retaining capacity and evidence, set MEMORY_MODEL and
HOURLY_PLANNER_MODEL back to gpt-6-luna in wrangler.toml and redeploy.
