# Worker test-suite audit — 26 December 2026

The goal is confidence in the current actor, not a particular test count.
The Worker suite started with 614 cases in 102 test files. After migrating
the generic contract, 611 cases remain across the same 102 files. 53 files
(389 cases) reference an isolated Worker/world or snapshot harness; the other
49 files (222 cases) cover units, adapters, static contracts and other
integrations. This is a source-based classification, not coverage analysis:
some isolated-world files also contain pure unit tests.

The full offline run took about 20 seconds. No model calls, remote state
changes or infrastructure are required. Keep the full suite in release CI;
don't make it a paid replay requirement.

## What changed

- Removed a redundant invalid-destination test: its no-mutation assertion
  is now in the full cache recovery test, which also checks the next
  constrained schema and return to the same prefix.
- Removed two obsolete stable-travel cache profiling cases: they exercised
  a retired schema implementation. Current generic tests compare the entire
  tool definition and developer prefix, and the real Worker prompt profiler
  checks two representative 12-patch requests against the 6k token ceiling.
- Replaced (rather than removed) the old flag-based generic A/B replay
  test with a canonical replay that verifies telemetry, pacing, travel and
  planner calls. Actor-only replay retains the captured plan. For future
  comparisons, use separate commits with the same capture and budget.
- Migrated historical scripted model replies to the actual generic wire
  format. Kept their original world, receipt, resource and goal assertions.

## Which coverage to keep

| Area | Decision |
|---|---|
| Generic catalogue / prompt cache | Keep the actual-request, Settings, dynamic live menu, stale-choice, recovery, translation and persisted-world checks. Do not duplicate them for another flag. |
| Action sequence (30 cases) | Keep interrupt, invalid tail, exact item receipt and watering round-trip checks. They catch different failures even though they share fixtures. |
| Bounded goals (35 cases) / completion receipts (15) | Keep distinct proof, wrong target, failed action and interruption cases. Consolidate fixtures over time, not success criteria. |
| Stable travel (24 cases) | Historical optional travel-included capability. Keep while that implementation exists; retire its tests together with the feature if removed. |
| Budget, privacy, database persistence, scheduler, visitors, websites and garden state | Keep fail-closed and persisted side-effect checks; these protect real cost and world state. |
| Live model comparison | Keep as a separate, explicitly approved, capped experiment; a scripted test cannot prove autonomous behaviour or actual cache savings. |

For routine development, run the feature's focused file(s), then the complete
suite and typecheck before merge. For this refactor, the seven-case
generic-action-catalogue file is a quick first check. A numerical target
such as 100 tests would discard coverage without demonstrating that
the risks are still tested. Further deletion should be justified by named
equivalent assertions or removal of the underlying experimental feature.
