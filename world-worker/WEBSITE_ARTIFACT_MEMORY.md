# Persistent website identity and recall

Two independent switches allow controlled evaluation and rollback. Both are enabled for the owner-approved live observation rollout:

- `WEBSITE_STABLE_GOALS_ENABLED`: the planner can use `website:<exact-slug>` as a completion target for draft, review, validation and release milestones. Only verified Workshop receipts count, in order and after the hourly baseline. A private side table attaches stable identity and the actual draft revision to the event; previous opaque revision proofs remain valid. Browser use still needs its exact release proof. An unspecified first draft counts only when first observed, not a later edit or a restored entrypoint. Older empty sites have unknown history.
- `WEBSITE_ARTIFACT_MEMORY_ENABLED`: a persistent private profile stores the site's bounded, authored README purpose, initial intention and a project link only when one active project is explicitly and unambiguously referred to. Lifecycle remains the source of truth for current stage and release status. Legacy records get their existing slug and status, not inferred purpose; the purpose is learned if Nimo subsequently reads or edits the README. No remote source crawl.

At hourly planning time, recall uses the current intention, previous pursuit, latest eligible thought and up to three active projects. At ordinary decisions it uses current intention, active pursuit, eligible latest thought, and explicitly related active projects. This happens away from Terminal as well as at Terminal, before the model chooses its next action. Recalled sites replace low-relevance recent sites in the existing catalogue, and ordinary off-Terminal context gets at most two compact entries. Visitor replies, urgent needs, active drawing and queued ordinary actions do not get additional actor recall. Terminal tools still require physical proximity. There is no forced project selection or duplicate block. New and unrelated sites remain possible.

Lexical recall (including plural variants and exact names) uses a small index, not embeddings or an additional LLM call. At most six indexed term lookups, eight hits each; up to three indexed project lookups, eight each; at most 240 bounded exact-name primary-key probes with six hits; at most 12 candidates hydrated and three returned. The recent catalogue remains limited to five; missing recalled entries are retrieved by primary key. Index and data initialization run in additive migration 107, with no public journal/schema changes. Profiles and private receipt identities are not exposed through public snapshots. Existing private Workshop source stays private. Backfill is a deployment-time operation, not a turn-time query.

The actor uses the existing exact live-menu schema while at Terminal in both experiment arms, as it already did during active drawing. It preserves available actions while reducing the expanded schema at Terminal; schema caching may be less effective. This common budget adjustment is not an artifact-recall effect.

## Offline verification

Run:
```sh
npm run typecheck --prefix world-worker
npm test --prefix world-worker
# Optional installed js-tiktoken module path for measured offline estimates:
NIMO_TOKENIZER=/absolute/path/to/js-tiktoken/dist/index.js node --test world-worker/tests/website-artifact-memory.test.mjs
```

Matched identical local fixtures capture actual actor and planner requests; model responses and Workshop are stubbed. Tests cover the 13 existing site names, stale and relevant catalogue entries, accurate lifecycle identity, purpose persistence and privacy, and indexed query plans. Offline o200k_base token estimates for the complete serialized text requests:

| Context | Recall off | Recall on |
| --- | ---: | ---: |
| Ordinary sparse actor | 5,112 | 5,160 |
| Fuller ordinary actor | 5,802 | 5,866 |
| Fuller Terminal actor | 5,482 | 5,354 |
| Fuller hourly planner | 5,039 | 5,046 |

These are representative estimates, not production usage measurements or absolute worst-case guarantees. No model behaviour or live D1 resource usage is established by these tests.

## Controlled live-model replay (not performed)

Use the same isolated starting snapshot, models, reasoning budgets, and time/turn limit for each arm. Compare stable goal verification independently before adding artifact recall. Meter all model calls against an explicitly approved spend; stub Workshop releases (no live publishing). Record actual model choices, exact revised site identity, ordered receipt completion, genuinely new projects, unrelated garden activity, repeated near-duplicate creations, D1 reads and token usage. A convincing outcome is voluntary return to a relevant existing project and meaningful revision, with unrelated pursuits still possible. A deterministic prompt/receipt test alone cannot establish that behaviour. The owner elected to observe live behaviour after offline checks instead of running a paid replay first. Both switches are enabled for that rollout; each can be disabled independently. Do not run a paid replay without explicit approval. Similarity-only matches are not evidence of a project relationship. Semantic recall, utilities/sketch artifact memory, and reasoning about unobserved pollinators are intentionally out of scope.
