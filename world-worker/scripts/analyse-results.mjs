// Compare two snapshot-experiment result files (baseline vs treatment).
// Usage: node world-worker/scripts/analyse-results.mjs baseline.json treatment.json
// Reads only the redacted decisions/calls arrays the harness already writes.
import { readFileSync } from "node:fs";

const TOOL_ACTIVITY = {
  start_sketch: "drawing", draw_strokes: "drawing", finish_sketch: "drawing",
  write_document: "writing", write_code_draft: "coding", travel_to: "exploring",
  inspect: "investigating", remember_object: "recording_observations",
  pick_fruit: "foraging", pick_flowers: "flower_gathering",
  plant_wildflower_seed: "gardening", take_can: "gardening", fill_can: "gardening",
  plant_seed: "gardening", water_plot: "gardening", harvest_crop: "gardening",
  eat_fruit: "eating", sell_item: "trading", buy_item: "trading",
  ask_oracle: "research", search_memory: "research",
  inspect_artwork: "art_feedback", hang_artwork: "art_feedback",
  create_project: "planning", update_project: "planning", expand_world: "planning",
  think: "reflecting", write_journal: "writing", request: "social",
  reply: "social", rest: "resting", update_intention: "planning",
};

function metrics(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  const decisions = data.decisions ?? [];
  const activities = decisions.map((d) => TOOL_ACTIVITY[d.tool] ?? d.action ?? "other");
  let repeats = 0, longest = activities.length ? 1 : 0, streak = 1;
  for (let i = 1; i < activities.length; i++) {
    if (activities[i] === activities[i - 1]) {
      repeats++;
      longest = Math.max(longest, ++streak);
    } else streak = 1;
  }
  const usage = (data.calls ?? []).reduce(
    (acc, c) => ({
      input: acc.input + (c.usage?.input_tokens ?? c.usage?.prompt_tokens ?? 0),
      output: acc.output + (c.usage?.output_tokens ?? c.usage?.completion_tokens ?? 0),
    }),
    { input: 0, output: 0 },
  );
  const progress=data.stallProgress??[];
  const firstProgress=progress.find(turn=>turn.verified.length)?.ordinal??null;
  let dry=0,longestAfterProgress=0;
  for(const turn of progress){
    if(firstProgress===null||turn.ordinal<=firstProgress)continue;
    dry=turn.verified.length?0:dry+1;
    longestAfterProgress=Math.max(longestAfterProgress,dry);
  }
  return {
    snapshotSha256:data.initial?.snapshotSha256??null,
    ...(data.stallScreen?{firstVerifiedProgress:firstProgress,
      attemptsWithVerifiedProgress:progress.filter(turn=>turn.verified.length).length,
      longestNoProgressRunAfterFirstProgress:firstProgress===null?null:longestAfterProgress,
      verifiedOutcomes:Object.fromEntries([...new Set(progress.flatMap(turn=>turn.verified))]
        .map(outcome=>[outcome,progress.filter(turn=>turn.verified.includes(outcome)).length])),
      maxDecisionInput:Math.max(0,...(data.promptSizes??[]).map(row=>row.tokens)),
      promptCompactions:(data.promptSizes??[]).filter(row=>row.trimmed).length,
      guardFailure:data.guardFailure,fixtureSketchStatus:data.fixtureSketchStatus,
      estimatedCostUsd:data.estimatedCostUsd}:{}),
    decisions: decisions.length,
    attempts: data.attempts?.length ?? decisions.length,
    rejectedReplies: data.attempts?.filter(status => status === "model_error").length ?? 0,
    rejectionCodes: (data.decisionFailures ?? []).map(failure => failure.reason),
    repeatRate: decisions.length > 1 ? +(repeats / (decisions.length - 1)).toFixed(3) : 0,
    longestStreak: longest,
    distinctActivities: new Set(activities).size,
    distinctTools: new Set(decisions.map((d) => d.tool)).size,
    failed: decisions.filter((d) => d.failed).length,
    intentionChanges: decisions.filter((d) => d.intentionChanged).length,
    activityCounts: Object.fromEntries(
      [...new Set(activities)].map((a) => [a, activities.filter((x) => x === a).length]),
    ),
    inputTokensPerDecision: decisions.length ? Math.round(usage.input / decisions.length) : 0,
    outputTokensPerDecision: decisions.length ? Math.round(usage.output / decisions.length) : 0,
    finished: data.finished ?? null,
  };
}

const [baselinePath, treatmentPath] = process.argv.slice(2);
if (!baselinePath || !treatmentPath) {
  console.error("Usage: analyse-results.mjs <baseline.json> <treatment.json>");
  process.exit(1);
}
const baseline = metrics(baselinePath);
const treatment = metrics(treatmentPath);
console.log(JSON.stringify({ baseline, treatment }, null, 2));
if (!baseline.finished || !treatment.finished ||
    baseline.attempts !== treatment.attempts || baseline.snapshotSha256 !== treatment.snapshotSha256 || !baseline.decisions || !treatment.decisions) {
  console.error("Incomplete or unmatched trial; no behavioural comparison.");
  process.exit(1);
}
console.log(
  [
    "",
    "Screening read (single run, not proof):",
    `- longest streak: ${baseline.longestStreak} -> ${treatment.longestStreak}`,
    `- repeat rate: ${baseline.repeatRate} -> ${treatment.repeatRate}`,
    `- distinct activities: ${baseline.distinctActivities} -> ${treatment.distinctActivities}`,
    `- rejected model replies: ${baseline.rejectedReplies} -> ${treatment.rejectedReplies}`,
    `- failed world actions: ${baseline.failed} -> ${treatment.failed}`,
    `- input tokens/decision: ${baseline.inputTokensPerDecision} -> ${treatment.inputTokensPerDecision}`,
  ].join("\n"),
);
