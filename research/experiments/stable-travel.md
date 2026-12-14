# Stable tools with travel insertion

[GitHub Actions run 49273375334](https://github.com/magickmomo/nimo/actions/runs/49273375334) completed all 144 episodes and 526 Luna calls. Usage-based cost with the harness conversion buffer was 27.9576p against a 40p cap. Task IDs 0, 1 and 2 map to open-ended, webpage and Oracle research in the raw JSON files.

| Arm | Calls | Cache hits | Input read from cache | Pence per call | Failed steps | Pence per accepted step | Pence per accepted step excluding inserted travel |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| filtered | 141 | 0 | 0.0% | 0.0546 | 0 | 0.0546 | 0.0546 |
| line | 127 | 0 | 0.0% | 0.0605 | 0 | 0.0605 | 0.0605 |
| stable | 135 | 134 | 36.8% | 0.0470 | 17 | 0.0538 | 0.0538 |
| travel | 123 | 123 | 33.5% | 0.0506 | 3 | 0.0490 | 0.0510 |

Each cell below covers 12 matched episodes. Oracle trips count successful explicit travel to the Oracle. Completion means queuing the question or saving the draft locally within five steps. Research answers and code quality were outside the measurement.

| Arm | Oracle trips | Oracle questions | Webpage drafts | Open-ended Oracle or Terminal use |
|---|---:|---:|---:|---:|
| filtered | 12/12 | 12/12 | 2/12 | 4/12 |
| line | 12/12 | 12/12 | 10/12 | 2/12 |
| stable | 8/12 | 7/12 | 12/12 | 0/12 |
| travel | 11/12 | 10/12 | 12/12 | 0/12 |

Five Oracle trips were inserted. Oracle rejections fell from 17 to zero. The other three rejected actions were an inspect, fruit pick and travel target in open-ended episodes. Open-ended Oracle and Terminal use stayed at zero with both stable schemas. The travel arm used sketching tools in these episodes, an exploratory signal about broader activity.

The travel arm uses the same tool schema as the stable arm and adds eligibility and missing requirements to its availability text. The planner queues the original selected action after one reachable travel step. Trials use rapid calls, a local isolated world and five world steps per episode. Cache retention and cost at live cadence are open questions.

The Worker typecheck and all 396 tests passed. The offline preflight covered all four arms and 13 targeted cases, including missing resources, changed conditions, a visitor and critical hunger.
