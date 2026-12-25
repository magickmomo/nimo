# Website project continuity (phase 1)

This opt-in change removes the dead end between a private terminal draft and a
managed website. It does not enable utility execution, public garden data or
unattended publishing.

## Behaviour

- With WEBSITE_LIFECYCLE_ENABLED=true, the existing write_code_draft action
  creates a managed private repository and saves its initial files. Existing
  IDs are rejected rather than overwritten; inspect/read/write continues them.
  With the flag off, the old dated-draft path is unchanged.
- Migration 100 stores a private bounded metadata projection in D1. The
  Workshop Git repository remains authoritative; inspect refreshes a known
  revision or discovers an existing managed project. Legacy projects can still
  be imported explicitly. This is not an automatic backfill of old drafts.
- The hourly planner sees up to five projects, even while away from Terminal,
  alongside the existing repeated inspection information. The ordinary actor
  sees up to three at Terminal. The current stage suggests next actions; leaving
  and resuming is voluntary. General project slots remain unchanged.
- Review retrieves a private entrypoint preview and reports an absent/empty
  index. Read remaining source chunks for semantic review. Validate checks the
  explicit selected files are readable at the current revision and index.html
  is nonempty. Neither action executes code, proves functionality, scans all
  secrets, or constitutes a complete semantic code review.
- Explicit publish independently checks the selected files again and keeps the
  existing publishing flags, identity checks, and stale revision guard.
  A release commit is not deployment verification. A later private edit does
  not remove an existing release.
- The specific WEBSITE_DRAFT_SAVED, WEBSITE_REVIEWED, WEBSITE_VALIDATED and
  WEBSITE_RELEASE_COMMITTED events are stored atomically with the local
  lifecycle projection. Each carries a bounded opaque reference for the slug
  and private revision, not source or private Git IDs. The hourly proof matcher
  checks the exact reference (null permitted only for saving any new draft).
  Repeated checks of an unchanged completed milestone or simple inspection
  cannot fabricate a new proof. An interrupted cross-service operation can
  require inspect/reconciliation; do not claim a missing historical receipt.
- Utility dry-run flags and loader configuration are unchanged. No extra LLM
  calls, new cron or automatic publish action.

## Validation

Run the World Worker test suite and typecheck, and Workshop Writer tests.
The isolated tests exercise one-action draft creation, private revision
checks, selected file publication, stale and disabled releases, edit
invalidation, opaque receipt matching and real hourly planner rollover
with a stateful local Workshop stub. Scripted choices prove wiring, not
spontaneous motivation.

Offline o200k estimate (whole serialized actor request; not model-reported
usage) on matched representative terminal fixtures before actor card compaction:
baseline 5,257 tokens; one website 5,417; five websites 5,744. The final actor
card is capped at three and omits the timestamp. Recheck on a fuller captured
snapshot before enabling; these fixtures cannot certify the absolute token
ceiling for every live world state.

## Rollout gates

No remote migration, deploy, merge or paid replay performed in this change.
Keep WEBSITE_LIFECYCLE_ENABLED=false until review and staging. Apply
100_website_lifecycle.sql to the isolated test database, update the Workshop
Writer before enabling the World Worker feature, and test both flags and
reconciliation locally/staging. Older drafts remain in place; do not
auto-publish or overwrite them. Keep CREATED_TOOLS_DRY_RUN=true,
CREATED_TOOLS_ENABLED=false and UTILITY_LOADER absent.

Follow-on phases: approved public read-only garden projection, verified
Pages deployment, bounded actual website use, lifecycle links to general
projects, and a matched behavioural replay with a stateful Workshop fixture
and both arms using the existing hourly planner. A real paid comparison needs
explicit approval and matched snapshots, model, budget and capabilities.
