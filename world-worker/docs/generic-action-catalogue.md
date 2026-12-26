# Generic actor actions and prompt cache

Status: canonical action vocabulary for the integrated actor. No database
migration, additional model call, infrastructure, or budget change.

## Vocabulary

The 29 diagnostic garden actions become 18 verbs. The model selects options
and targets from a single live menu. The generic target is an ID, a direction,
a numeric project/sketch ID, or a fixed equipment ID as appropriate.

| Action | Options and examples |
|---|---|
| ask | target oracle; question |
| travel | kind object + current numbered target, or kind tile + x/y |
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
same vocabulary, then persists the same internal steps as before. Future
queued travel may use a known object ID (which is validated when that step
executes), so a routine round trip to the well can return to the current plot.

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

With the cached actor path, an isolated matched 12-patch fixture and a fuller
fixture (two projects, active sketch, inventory, inspected vending and tree
stock, memories), o200k_base estimates across the **whole serialized request**:

| Fixture | Legacy | Generic |
|---|---:|---:|
| Shop | 5,252 | 5,145 |
| Fuller | 6,105 | 5,947 |

The generic tool definitions alone are estimated at 2,960 tokens in both
fixtures; the tool + developer prefix at about 3,621 tokens. These are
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
frequent, its cache misses may erase the benefit. No persisted-world conversion is needed.

The original flag-based A/B replay is retired: there is no legacy arm within
the integrated actor. Compare separate revisions using the identical snapshot,
capture time, model, decision limit and independently equal approved budgets.
Use `--generic-actions` for a canonical actor replay with the hourly planner,
or `--generic-actor` to retain the captured pursuit without requesting a new
hourly plan. The redacted report includes complete-prefix hashes, input/cache
reads/cache writes, output tokens, inputs over 6k, actor charges, plan and
action diagnostics. Missing provider cache-write fields are reported as unknown.
Scripted preflights have no API cost. They prove mechanics, not voluntary model
behaviour or real provider cache retention.

The cached and uncached integrated actor both use the same vocabulary.
Uncached and recovery requests are constrained to live offers. The earlier
non-integrated decision and separate planning protocols remain for historical
replay and explicit experimental configurations; they are not an alternate
generic-action flag in the deployed integrated actor.
