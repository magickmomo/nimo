# One discovery marker (preview)

Nimo may propose a small stone cairn only while standing on a visited,
walkable tile without an existing flower patch. One pending proposal or one
placed marker is allowed. The tool takes a short note, never coordinates:
the Worker records the actual location. It does not set or replace Nimo's goal.

An owner can approve or decline in Settings → Discovery marker. The UI shows
the exact location and note before approval. Only approval makes the note
public and inserts the verifiable placement event. The decision's model reply
and the pending note stay out of public snapshots and tool diagnostics.
Declining allows a fresh proposal. Stale reviews and double approval are
rejected. The approved marker remains walkable and can be read on the map or
inspected by Nimo from the tile or a neighbouring tile.

The runtime flag `DISCOVERY_MARKER_ENABLED` is off by default. For an isolated
deployment only, apply `world-worker/migrations/042_discovery_marker.sql` to
the isolated database, then run that Worker with the flag set to `true`.
Never point a preview at the live database. A future approved live rollout
must explicitly apply the migration before switching on the flag; this
branch does not turn on the flag or change the production deploy workflow.
When enabled, the worker uses a single-row lookup on a real turn and on a full
snapshot, not on lightweight polling. No extra model calls.

Verified with in-memory Worker tests: proposal privacy, owner review, stale
and repeated reviews, travel and inspect, occupied/unknown tiles and flag
off. Browser-tested the same flow with the real local Worker and a mocked
model reply. No live behaviour was forced and no provider call was made.
Offline full-payload input estimates (including tools and a 384-token
allowance) went 5,336 → 5,447 for a full-bag fixture and 5,066 → 5,177 in an
empty-can fixture. These are estimates; check representative live prompts
again before enabling. The first behavioural question is whether Nimo
returns to the marker or treats it as background.
