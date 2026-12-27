# Entity and measured-evidence audit

The Boxing Day audit exposed two different failures, not two lost memories:

* The planner could name a sketch by title while the journal identified a committed draw, finish or hang by ID. A title is not unique or necessarily retained in a short recent-art catalogue.
* The durable measurements remained present. Nine directly selected blue-fruit eating decisions and one queued eating decision had zero-benefit measurements in their preceding archived actor requests. Some preceding gathering requests at comfortable fullness lacked the known measurements. As of 27 December, 79 uncensored blue-fruit measurements were zero (51 legacy fruit actions, 28 generic eat-item actions); 84 uncensored amber measurements were +35. These are observations, not preferences or rules about what Nimo must do.

## Identity contract

Actor stopping conditions and hourly completion proofs now resolve familiar names to scoped entity IDs at selection. For a new named drawing, the commit's actual sketch ID pins subsequent milestones, including after a catalogue rotates or a duplicate title exists. A currently active page is unique; ambiguous existing gallery titles cannot silently bind later. The committed start identity lives in the existing private episodic outcome JSON. Other supported entity types include items, plots, patches, objects, and draft slugs. Exact website revision and release proofs retain their existing separate rules. Old journal events retain compatibility matching; the change does not backfill or rewrite old episodes. Public journal messages are unchanged; the planner can see which drawing ID is already displayed.

The hourly reader only looks up candidate events for remaining requirements using the existing primary key. No migration, extra model call or additional D1 write is required. Unresolved or ambiguous identity cannot certify a new scoped proof. A read failure postpones the receipt check instead of blocking ordinary actions.

## Evidence delivery

For contextual recall, known food effects reach both actor and hourly planner before a relevant gathering choice, even at comfortable fullness. Actual observations still come from durable action effects, with the shared four-fact / 384-byte budget and no hard-coded food preferences. The actor and planner distinguish a successful action from its effect on the goal. There is no ban on gathering or eating a particular food, repeating an experiment, or choosing a different goal.

Existing private decision-input archives contain the exact request and selection. New selected archives include a compact evidence trace. The offline command also works on old exports:

```sh
node scripts/audit-decision-evidence.mjs page-1.json page-2.json
```

It reports the selected tool, its resolved measurement target, and any matching measured facts in the exact request. `delivered` means evidence was in the model input; it does **not** establish that the model understood it or that the decision was irrational. `not_delivered` means no matching measurement was found in that request, not that storage was empty. `target_unresolved` means the request does not establish the measurement target; `context_unreadable` means the input format was not recognized. These diagnostics cover actual model selections, not subsequent queued execution, so use the committed action journal to investigate queues. For a missing fact, verify the indexed `action_outcomes`/`action_effects` record and its observation time separately before attributing it to retrieval or storage. No model is called and no raw memory statements are printed.

## Verification

Run the Worker suite and type check, plus the offline request profiler. Its rich fixtures include prior measured effects and comfortable/hungry states. The scripted choices prove identity, retrieval, and persistence mechanics; they do not predict how often live model decisions will use the evidence. Observe the next daily audit after an approved deployment rather than adding another fruit rule.
