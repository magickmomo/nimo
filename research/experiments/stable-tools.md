# Stable tool catalogue on Luna

[Run 49267229221](https://github.com/magickmomo/nimo/actions/runs/49267229221) completed 405 decisions for 21.5181p by the repository usage calculation including 1.25 conversion buffer. No truncation or budget stops. Raw episodes in stable-tools.json. Costs in micro GBP. Calls record input i, cached reads c, cache writes w, output o, estimated input n and sequence seq.

Three matched starts away from both destinations, four repetitions each, rotating arm order, five actions maximum. All arms share a compact output envelope, so filtered approximates production. Line adds current availability, destinations and capability hints. Stable keeps that line and fixes 44 choices across calls, including removing instance-specific enums. The local Worker still validates choices. No live world changes.

|Arm|Calls|Read hits|Cached input|p/call|Rejected|p/accepted action|Total p|
|---|---:|---:|---:|---:|---:|---:|---:|
|Filtered|144|0|0%|0.0547|0|0.0547|7.8732|
|Line|121|0|0%|0.0603|0|0.0603|7.2913|
|Stable|140|139|39%|0.0454|24|0.0548|6.3536|

Each row below covers 12 episodes. First and trip count explicit travel to the relevant object, excluding coordinate moves. Success means locally saving a draft or queuing a question, either for free choice. Content quality and answers were not evaluated.

|Arm|Task|First|Trip|Success|Rejected|
|---|---|---:|---:|---:|---:|
|filtered|free|2|4|4|0|
|filtered|web|3|3|3|0|
|filtered|leaves|2|12|12|0|
|line|free|1|2|2|0|
|line|web|10|10|10|0|
|line|leaves|5|12|12|0|
|stable|free|0|0|0|0|
|stable|web|12|12|12|0|
|stable|leaves|0|6|3|24|

All spontaneous successes were Oracle questions. Stable had 21 rejected Oracle requests and three invalid travel choices across 11 research episodes. Repeated identical failed states can increase cache reuse. Even restricting to first calls, stable averaged 0.0424p versus filtered 0.0501p. Rapid synthetic calls may overstate savings at live intervals. The line and schema changes interact with model output length and task mix. Keep experimental. Test a stable core of always-legal tools plus a small local menu next.
