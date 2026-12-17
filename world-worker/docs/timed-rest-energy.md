# Timed rest and work energy

Production defaults stay off. Use these variants in a private replay or preview, never switch flags merely to run tests:

| Variant | TIMED_REST | WORK_ENERGY |
| --- | --- | --- |
| Control | false | false |
| Timed rest only | true | false |
| Timed rest + energy | true | true |

A successful Rest starts one ten-minute pause at the current position, logs one Rest receipt, and preserves unrelated goals and projects. The Worker waits without another decision or reservation. A pending visitor or critical fullness can end the pause early; the usual budget and pacing still apply. A rest receipt continues to mean Nimo actually started resting, not a claim that ten minutes have elapsed. No action queue continues through the pause.

When energy is on, the Worker charges verified effort on committed turns. Starting or failing a move costs nothing; the distance charge is from the actual completed route. A drawing charge scales with saved strokes. Low energy never blocks work or causes random failures. At 100% energy, a rest attempt returns “You are well rested. Perhaps you can do something else.” No pause, recovery, or success receipt is recorded. A real rest completes a goal with a matching rest criterion; the blocked attempt does not. Recovery is proportional to remaining deficit, with the garden nook recovering at 1.5× the underlying rate. After settling under the decision lease, the next accepted decision consumes one small recap. Budget-exhaustion bench behavior remains separate and gains no new call or energy credit.

The first values are provisional. Compare model decisions during the same elapsed time, share of time resting, energy when rest begins, and receipts linked to resuming a previous project. Keep the same starting state and clock; do not interpret fewer rests as success by itself. The scripted Worker's tests validate mechanics, not autonomous preferences.
