# Game action outcomes

The Worker records outcomes from the authoritative action, not a model
description or a later diff of the whole world. Harvest and vending resource
checks use the item/crop registry and fresh execution state. Atomic database
guards still recheck affordability, capacity and existing receipts before a
mutation commits.

A successful harvest reports its plot transition, the crop gained and space
used. A settled purchase reports its debit and any bag or ownership change.
A known resource blocker reports a reason and shortfall with no changes.
An unrelated failure or concurrent update is not evidence that the intended
mutation succeeded.

The existing episodic record links the structured fact to its journal event.
This layer adds no pre-action prompt notices and does not enable new recall.
Keep the question of when to use an outcome in memory separate from recording it.
