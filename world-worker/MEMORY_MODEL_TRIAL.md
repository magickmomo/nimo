# 48-slot Terra memory trial
> Historical proposal: the Ember comparison branch supersedes the default Terra routing below; both Ember and Luna use 48 slots, and Luna High remains the default. See COGNITIVE_MODEL_REPLAY.md.

Scope: active personal memory capacity 24 → 48; independent memory review
uses `gpt-6.1-terra` at low reasoning effort instead of Luna at high. Ordinary
decisions and hourly planning retain their existing routing and recall lengths.
The durable memory store and Oracle history are unchanged. Existing entries,
retired memories, cursor and evidence are not rewritten; new slots fill only
when verified experiences warrant it.

## Safety and cost

- Review trigger, three-proposal maximum, evidence validation and atomic
  lease/cursor commit do not change.
- Terra is allowed only for memory requests in the API budget gate.
- Current caps remain 20p/day and £6.20/month. The conservative reservation
  includes output reasoning tokens and cache-write pricing; actual usage is
  settled from provider usage metadata. A denied review retains its cursor.
- Terra standard rates are $1/$0.05/$5 per million input/cached-input/output
  tokens; cache writes are $1.25 (30m) or $2.50 (12h). Source:
  https://developers.openai.com/api/docs/models/gpt-6.1-terra
- The higher input price and larger candidate context may consume the existing
  allowance faster even if low reasoning uses fewer completion tokens.
- To roll back the model alone, set MEMORY_MODEL=gpt-6-luna and
  MEMORY_REASONING_EFFORT=high; leave the 48 slots intact.

## Evaluate before attributing improvements

For a clean replay, freeze one local snapshot of the existing memories and
verified experience batches; run each configuration from an identical copy,
never against the live database:
1. Luna High, 24 slots (base revision).
2. Luna High, 48 slots (candidate revision with MEMORY_MODEL and
   MEMORY_REASONING_EFFORT overridden).
3. Terra Low, 48 slots (candidate revision).

Keep events, order, cursor, recall context, validation and budget equal.
Arm 2 separates increased retention from a model improvement. On a matched
run, record elapsed time, input/cached/output/reasoning tokens and ledger
charges, rejected proposals, duplicate or contradictory lessons,
usefulness and faithfulness to cited evidence, retained diversity, and whether
meaningful memories are later recalled and applied. Look for fewer repeated
mistakes, not simply more filled slots. Use blind review if possible.
Do not claim improvement from a mocked response or a single live day.

After explicit owner approval of activation, compare the previous day(s) with
the Terra trial using NIMO_CONSOLIDATION_USAGE, NIMO_CONSOLIDATION and the
memory-purpose api_budget_calls ledger (model, charged, status, token counts).
Watch pending evidence / cursor lag and number of successful reviews: a 20p
cap might permit fewer reviews under Terra. A live before/after comparison is
observational, not a matched replay.

Offline checks do not contact the provider or modify remote state.
