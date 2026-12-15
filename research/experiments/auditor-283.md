# Serial independent auditor replay

[Run 49594486086](https://github.com/magickmomo/nimo/actions/runs/49594486086) used one replacement snapshot captured 15 December 2026 at 16:50:48 UTC and four separate local copies. No initial goal or queued action. See the [experiment code](https://github.com/magickmomo/nimo/tree/bf657a851c68cda2ed036f24ce8ee258a2276482/world-worker/scripts) and [redacted data](auditor-283.json). The job exited with a partial result. Both snapshot cleanup and encrypted trace upload succeeded.

| Arm | Attempts | Model errors recorded | Accepted steps | Goals formed | Closed with in-goal evidence | Charged or reserved (p) |
|---|---:|---:|---:|---:|---:|---:|
| control | 27 | 2 | 28 | 0 | 0 | 2.9209 |
| embedded | 50 | 2 | 58 | 14 | 13 | 3.3998 |
| auditor | 50 | 41 | 11 | 5 | 4 | 1.8851 |
| feedback | 20 | 1 | 19 | 3 | 2 | 2.4399 |

The control and feedback arms stopped at their second unsettled request (HTTP 503). That last attempt is counted in attempts but excluded from the recorded model error tally. The auditor arm had 41 model errors, only one identified as an HTTP 503. The remaining reasons were not recorded. Accepted steps include queued actions. The serial run accounted for 10.6457p including reservations for unconfirmed usage. The first partial run accounted for 4.6685p, bringing the total to 15.3142p against the 20p cap. These are repository estimates, not billing statements.

Review of private traces found 21 of 22 criteria involved fruit. All 19 recorded closures cited fruit actions. This is evidence of a functioning goal lifecycle for some simple goals. It does not establish semantic correctness or increased variety. Embedded formation produced 17 meals, nine starting at 80% fullness or higher. The feedback arm issued six writes and nine reads on a document task. The reviewer could see revision metadata and retrieval receipts but could not verify a content requirement. Stagnation feedback alone could not supply the missing evidence.

One trajectory per arm, unequal run lengths, abbreviated receipt contents, simulated background services and unclassified model errors prevent a reliable ranking. Before further paid tests, record safe validation reason codes, test goal-specific evidence coverage offline, and measure repeated objective families separately from closure counts.
