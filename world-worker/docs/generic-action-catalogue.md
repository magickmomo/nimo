# Generic actor actions and prompt cache

Status: staged behind `GENERIC_ACTIONS_ENABLED=false` (requires the existing
cached actor path). Do not turn it on in production until a matched replay
compares the exact same real snapshot, actor/planner model, time and budget.
No database migration, additional model call, infrastructure, or budget change.

## Vocabulary

The 29 diagnostic garden actions become 18 verbs. The model selects options
and targets from a single live menu. The generic target is an ID, a direction,
a numeric project/sketch ID, or a fixed equipment ID as appropriate.

| Action | Options and examples |
|---|---|
| ask | target oracle; question |
| travel | kind object + target, or kind tile + x/y |
| inspect | kind direction, artwork, or marker |
| note | target object; label, observation |
| collect | kind fruit / flowers / equipment; target tree / patch / watering_can |
| edit_world | kind wildflower_patch; target patch; destination cardinal direction or clear |
| plant | kind plot or wildflower; target plot or direction |
| discard | kind fruit or garden_item; target item |
| eat | target edible item |
| buy | target item, including trowel |
| project | operation create or update; project details |
| fill | target watering_can |
| water | target plot |
| harvest | target plot |
| sell | operation quote, confirm, or cancel; item or quantity when required |
| sketch | operation start, draw, paper, review, undo, finish |
| display | kind artwork; target finished sketch |
| propose_world_change | proposal details; does not modify the world |

E.g. `{"action":"buy","target":"trowel"}`,
`{"action":"collect","kind":"fruit","target":"tree_001"}`.
The mental, memory, journal, terminal website, document, utility and visitor
contracts remain separate where appropriate. Goal evidence names and receipt
IDs are intentionally not renamed. A generic action translates back to the
existing discriminated DecisionTool, which is validated against live native
permissions and executed by the existing Worker. The action queue uses the
same vocabulary, then persists the same internal steps as before.

## Cache layout

- Keep the entire top-level tool definition, order, and developer prefix
  byte-identical across normal movement, inventory, targets, sketch/project
  changes and terminal offers. Configuration changes may intentionally cause
  a cache miss.
- Stable shared argument shapes reduce repeated schema text; semantic
  combinations aren't permissions. Live IDs and operation options are supplied
  in the dynamic user context, after the existing explicit 30-minute cache
  breakpoint. The native validator and resource checks remain authoritative.
- Keep the constrained recovery schema for a rejected action. This is a
  deliberately different cache prefix for the recovery turn; subsequent normal
  decisions return to the stable prefix. Visitor replies and dedicated
  website/action-resolution requests retain their existing specialized paths.
- Retain provider usage counters, including cached_input_tokens, so actual
  billed input and cache reuse can be inspected rather than inferred.

## Offline evidence

With the production flags, an isolated matched 12-patch fixture and a fuller
fixture (two projects, active sketch, inventory, inspected vending and tree
stock, memories), o200k_base estimates across the **whole serialized request**:

| Fixture | Legacy | Generic |
|---|---:|---:|
| Shop | 5,252 | 5,133 |
| Fuller | 6,105 | 5,934 |

The generic tool definitions alone are estimated at 2,912 tokens in both
fixtures; the tool + developer prefix at about 3,619 tokens. These are
tokenizer estimates, not provider measurements or promises of savings.
Reproduce with `NIMO_TOKENIZER=/absolute/path/to/js-tiktoken/dist/index.js node world-worker/scripts/profile-generic-actions.mjs`
(or install js-tiktoken separately). The script uses only in-memory SQLite
and a stubbed endpoint.

Tests exercise the actual shop purchase, persistent patch move, watering and
flower collection, reject unavailable choices without mutation, verify
translation of the generic queue, and compare the entire serialized schema
and cacheable prompt across turns. They cannot show whether the live model
understands the taxonomy better or receives actual cache hits.

## Activation gate

Use the matched production snapshot replay with a mutually agreed spending cap.
Compare completed goals and routine care, model rejections, repetitive actions,
actor/planner inputs and outputs, cache read/write usage, and actual cost per
successful decision. Observe recovery rate; if constrained recovery is
frequent, its cache misses may erase the benefit. Roll back by disabling the
flag; no persisted-world conversion is needed.

The production replay harness has a dedicated `--compare generic-actions`
mode (both arms retain the hourly planner). It accepts an explicitly approved
even `--paid-cap-pence`, split exactly in half. Use 34–50 decisions per arm.
A scripted preflight can run with no cap and no API key. The redacted report
includes complete-prefix hashes, observed actor input/cache reads/cache writes,
output tokens, the number of inputs over 6k, actor charges and both arms' plan
and action diagnostics. A missing provider cache-write field is reported as
unknown. Fast isolated replay may overstate production cache retention; it does
not simulate external website/Oracle effects or future visitors.

If both full planner arms stop before making actor choices, use
`--compare generic-actor` to isolate the action contract. The existing live
hourly state in the copied snapshot still advances receipts, expires or
completes normally; no new hourly plan is purchased (the replay has no
archive binding). Both arms retain the same schedule and snapshot. This
diagnoses actor behaviour and caching, not the hourly planner redesign.
