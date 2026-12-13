# Action outcome memory

This experiment asks whether Nimo uses measured outcomes to choose between
available options. Keep the live configuration unchanged during offline tests.

## Experiment settings

| ACTION_OUTCOME_MEMORY | Decision behaviour | Projection |
| --- | --- | --- |
| unset or false | Existing reflection and catalogue behaviour | Off |
| control | Full food menu and no predicted remote sale effects | Off |
| true | Same menu plus observedActionHistory when relevant | Read and write |

Both trial arms bypass the critical-food shortlist. They preserve physical
constraints, the usual guard against consecutive reflection, direct shop
prices, current inventory and ordinary memory. A previous meal never removes
the fruit or its source tree in either arm. The control must use the explicit
control setting because the default may restrict food choices after reflection.

## Recording and retrieval

The executor reports a committed meal, harvest, purchase or settled sale, or
a measured reason why an attempt made no change. Quotes, cancellations and
generic errors supply no measurement. Episodes retain the original event link.
The optional projection keeps the latest event per action, target and failure
condition. It aggregates count, sum, minimum and maximum by measured dimension.
Boundary-limited measurements are excluded. Replayed and older event IDs do
not increment the counts. A sale sample represents one transaction, including
all units in it. Different quantities can produce a range. The aggregate
does not estimate the effect of a particular quantity. Locations and categorical
transitions refer to the latest observation only.

Apply migrations 048 then 049 before enabling writes in an approved environment.
On an existing 048 database, only the last measured value can seed each series.
The migration never fabricates earlier measurements from a lifetime count.
Unsetting the flag stops projection reads and writes without deleting evidence.

The menu adapter maps local actions to observable targets, such as a crop
rather than its plot. It also identifies active needs and resource conditions.
A single indexed query considers up to 48 direct keys and 16 additional matches
between carried targets and reachable locations. An indirect observation must
share a metric with a need or a word in the goal. This lets a full bag bring
back a previous interaction affecting bagSlotsFree without prescribing a sale.
A previous failure appears only with a matching condition. Unobserved options
remain available and have no inferred effect.

Relevance uses matching metrics, current conditions and simple goal word
overlap. Neither sign nor magnitude contributes to rank. Ties use a stable
key. Up to four whole facts fit in a separate 384-byte JSON allowance. No
ordinary memory is required or evicted. This is a size bound on one field,
not a guarantee about provider token counts. No further model call is made.

To extend direct recall, emit an outcome after the action commits and map
the menu arguments to the same target identity. Add new measured dimensions
to OutcomeChange when needed. A new solution to a resource problem requires
no action pairing in the ranker. The offline deposit test exercises this
using a synthetic chest with no corresponding game rule in the ranker.

## Verification

From world-worker run the offline tests with this command.

    node --test tests/action-outcome-recall.test.mjs tests/action-outcome-lifecycle.test.mjs

The lifecycle suite executes real Worker actions, advances unrelated turns,
reopens independent SQLite copies and compares control and treatment.
The paired meal fixtures use normal, reversed, equal and unknown effects.
A separate critical-need fixture checks that the previously harmful option
is still executable after reflection. Model responses are scripted.

Set NIMO_ACTION_RECALL_PAYLOADS to a temporary file path to capture synthetic
request pairs including tools. Offline o200k_base estimates for the input
text and serialized tools were 3,325 to 3,360 and 4,940 to 4,975 with the
larger integrated queue. Verify actual input usage against the 6,000 ceiling
before rollout.

A paid behavioural replay requires separate approval. Use identical saved
states per pair, balance menu order, hold model and budget fixed, and check
for meal clues in recent experiences and ordinary memories. Record the first
action, first fruit eaten, no-meal rate and turns to a verified fullness gain.
Test whether preference follows the measured effect when colours reverse.
Report equal and unknown effects separately. A scripted response cannot
establish an autonomous preference.
