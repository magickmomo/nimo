# Experiment: repetition summary vs raw recent events

Branch name (suggested): `experiment/nimo-repetition-summary`

## Hypothesis

Nimo loops partly because the decision context either (a) shows raw recent
events, which the model pattern-completes into more of the same, or (b) shows
only one event (current compact mode), so the model cannot tell it is
repeating itself.

An aggregate, second-order summary — activity counts over the last 20
decisions, unchanged/failed outcomes, current streak, and recently unused
available activities, with **no original event text** — should break loops
faster than either, at lower token cost than raw history.

## Design (one variable, same snapshot)

Two arms, run sequentially in one workflow from **one** exported snapshot so
both start from identical world state, model and settings:

- **Arm A (baseline):** current live configuration, `REPETITION_SUMMARY` off.
  Compact context, one recent event.
- **Arm B (treatment):** identical, except `REPETITION_SUMMARY=true`, which
  adds a `repetition` object to the decision context (see
  `repetition-summary.ts`) and one instruction line explaining it.

Each arm: **20 decisions** via the existing snapshot harness
(`world-worker/scripts/snapshot-experiment.mjs`), which needs two small
changes: honour a `DECISIONS` env var (currently hardcoded to 50) and pass
`REPETITION_SUMMARY` through to the worker env. See
`decide-integration.patch`.

Optional third arm later (not in this draft): 4 raw recent events, to confirm
the earlier observation under controlled conditions. Do not run it in the
same screening pass; one variable at a time.

## Metrics (computed from the redacted results JSON)

`analyse-results.mjs` compares the two arms on:

- repeat rate: fraction of decisions whose activity equals the previous one
- longest same-activity streak
- distinct activities and distinct tools used
- failed decisions
- intention changes
- input/output tokens per decision (from recorded usage)

Primary: longest streak and repeat rate. Guardrails: failed decisions must
not increase; input tokens per decision should stay within the 4,000–6,000
budget and ideally within ~5% of baseline (the summary is ~60–90 tokens).

## Acceptance (screening, not proof)

Treat as promising if Arm B shows a shorter longest streak **and** lower
repeat rate with no guardrail breach. A single 20-decision run is a screen:
model stochasticity means an ambiguous result is inconclusive, not a
rejection. If promising, repeat from a second snapshot before enabling live.

## Confounds to note in results

- Same snapshot, but the two arms diverge after decision 1; later context
  differs by design. Compare behaviour, not identical choices.
- Visitor messages, journey state and clock are inherited from the snapshot;
  record the snapshot hash (the harness already does).
- Curiosity/fullness start identical; divergence there is an outcome, not a
  confound.

## Files in this draft

- `repetition-summary.ts` — drop into `world-worker/src/decision/`
- `repetition-summary.test.mjs` — drop into `world-worker/tests/`
- `decide-integration.patch` — wiring: env flag, context field, instruction
  line, snapshot harness `DECISIONS` + flag passthrough
- `nimo-repetition-summary-20.yml` — drop into `.github/workflows/`;
  pushes run smoke checks with a synthetic snapshot, without remote data or
  model calls. To explicitly start the paid comparison without merging this
  experiment to main, push a commit on the experiment branch whose entire
  message is `Run paid Nimo repetition experiment`. If manual dispatch is
  available, select the experiment branch and check `run_paid`. Both arms use
  copies of one read-only export.
  Each arm has 20 primary attempts; rejected replies consume attempts and are
  reported separately. An arm stops on provider/internal failures or a fourth
  rejected reply. No behavioural comparison is printed for incomplete arms.
- `analyse-results.mjs` — drop into `world-worker/scripts/`; compares arms

Nothing here deploys or touches the live world: the export is read-only and
both arms run on disposable in-memory copies, as with previous snapshot
experiments. The paid cost is 40 live decisions plus any consolidation calls
the harness already makes.
