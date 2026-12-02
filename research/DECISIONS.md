# Decision register
Owner-approved principles: general rather than food-specific memory; preserve physical outcomes; meaningful-experience consolidation; no cooldowns in experiments; compare new runs against historical evidence instead of rerunning old architectures unnecessarily; no production deployment or main merge during experiments.
Proposed (not accepted): structured thinking, progress tracking, reflective consolidation refinements, semantic precision, identity changes, simplification, library, long validation. See ROADMAP. Record each acceptance/rejection with date, experiment ID, evidence, rationale and commit.

## 2026-11-27 — W003-E00

The owner approved the clock fix, private snapshot retention, evidence telemetry and one 50-decision run after offline verification. The experiment kept the existing cognitive architecture. [Implementation and launch](https://github.com/magickmomo/nimo/commit/421b75a5c667714b8d9e73aadbdd37705d4aa85f) · [Verified corrected run](experiments/W003-E00/corrected-results.md). W003-E01 remains outside this approval.

The owner accepted the corrected W003-E00 run as the comparison baseline on 27 November 2026. The matched snapshot and documented inspection loop anchor future comparisons. [E00 analysis](experiments/W003-E00/analysis.md) · [Proposed E01 specification](experiments/W003-E01/specification.md).

## 2026-11-27 — W003-E01

The owner authorised implementation and one 50-decision run from the accepted E00 snapshot. [Candidate `ba8d851`](https://github.com/magickmomo/nimo/commit/ba8d8510c655ed8acc13763a3fa8e2207de4bef1) · [offline verification](experiments/W003-E01/verification.md) · [run and analysis](experiments/W003-E01/results.md). The paid approval has been used. Acceptance remains pending.

## 2026-11-27 — W003-E02

The owner provisionally accepted E01 and approved the [E02 specification](experiments/W003-E02/specification.md) and one paid 50-decision screening on the exact E00 snapshot after offline verification. E03 remains outside this approval.

E02 passed offline verification. Its one paid attempt stopped at 38 completed decisions and one model error. [Partial results](experiments/W003-E02/results.md). Candidate acceptance remains pending.

## 2026-12-02 — Consolidation

Owner authorised consolidation of accepted E02F (accepted 2026-11-28) and promotion to main after offline checks. PRs #156 and #157 integrate the experimental chain. Production uses full perception and instant coordinate/object travel without bypassing the 30-second cognition cooldown. Preserve production Oracle quota and pricing for now; experimental free-per-run quota remains isolated. Next work: budget management, then energy. No paid runs authorised for consolidation.
