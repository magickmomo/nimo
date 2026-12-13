// Aggregate repetition summary for the decision context.
//
// Design intent: show the model statistics about its own recent behaviour,
// never the raw events. Raw near-identical events act as few-shot examples
// and reinforce the loop; counts and streaks read as facts to react to.
// Pure and self-contained so it can be unit-tested like curiosity.ts and
// adds no database reads (history is already loaded for the tick).

export type RepetitionEvent = {
  kind?: string | null;
  action?: string | null;
  content?: string | null;
};

export type RepetitionSummary = {
  windowDecisions: number;
  activityCounts: Record<string, number>;
  currentStreak: { activity: string; count: number } | null;
  unchangedOrFailed: number;
  unusedAvailableActivities: string[];
};

// Event actions (journal) -> activity. Only completed/attempted decisions
// count; system and diagnostic events are ignored by the caller filter.
const EVENT_ACTIVITY: Record<string, string> = {
  INSPECT_OK: "investigating",
  INSPECT_ERROR: "investigating",
  OBJECT_NOTE_OK: "recording_observations",
  OBJECT_NOTE_ERROR: "recording_observations",
  TRAVEL_OK: "exploring",
  TRAVEL_ERROR: "exploring",
  PICK_OK: "foraging",
  EAT_OK: "eating",
  DISCARD_OK: "inventory_management",
  FLOWERS_PICKED: "flower_gathering",
  FLOWER_SEED_PLANTED: "gardening",
  FLOWER_DISCARDED: "inventory_management",
  SELL_ITEM_OK: "trading",
  PURCHASE_OK: "trading",
  PURCHASE_FAILED: "trading",
  PURCHASE_ERROR: "trading",
  SKETCH_STARTED: "drawing",
  SKETCH_DRAWN: "drawing",
  SKETCH_FINISHED: "drawing",
  ARTWORK_INSPECTED: "art_feedback",
  GALLERY_ARTWORK_HUNG: "art_feedback",
  PROJECT_CREATED: "planning",
  PROJECT_UPDATED: "planning",
  ORACLE_ASK: "research",
  RETRIEVAL_OK: "research",
  TERMINAL_DRAFT_SAVED: "coding",
  TERMINAL_DRAFT_FAILED: "coding",
  THINK: "reflecting",
  WRITE_JOURNAL: "writing",
  REQUEST: "social",
  REPLY: "social",
};

// Offered tool names -> activity, for the "unused recently" list. Mirrors
// the activity names in curiosity.ts so the two signals agree.
const TOOL_ACTIVITY: Record<string, string> = {
  start_sketch: "drawing",
  draw_strokes: "drawing",
  finish_sketch: "drawing",
  write_document: "writing",
  write_code_draft: "coding",
  travel_to: "exploring",
  inspect: "investigating",
  remember_object: "recording_observations",
  pick_fruit: "foraging",
  pick_flowers: "flower_gathering",
  plant_wildflower_seed: "gardening",
  take_can: "gardening",
  fill_can: "gardening",
  plant_seed: "gardening",
  water_plot: "gardening",
  harvest_crop: "gardening",
  eat_fruit: "eating",
  sell_item: "trading",
  buy_item: "trading",
  ask_oracle: "research",
  search_memory: "research",
  inspect_artwork: "art_feedback",
  hang_artwork: "art_feedback",
  create_project: "planning",
  update_project: "planning",
  expand_world: "planning",
  think: "reflecting",
  write_journal: "writing",
  request: "social",
  reply: "social",
  rest: "resting",
};

const FAILED = /(_ERROR|_FAILED)$/;
const UNCHANGED = /\bunchanged\b|\bno change\b/i;

export function repetitionSummary(
  history: readonly RepetitionEvent[],
  availableTools: readonly string[],
  windowDecisions = 20,
): RepetitionSummary {
  // history is newest-first, as loaded for the tick.
  const decisions: { activity: string; unproductive: boolean }[] = [];
  for (const event of history) {
    const action = event.action ?? "";
    const activity = EVENT_ACTIVITY[action];
    if (!activity) continue;
    // A multi-step drawing is one episode, not several decisions.
    if (activity === "drawing" && decisions[0]?.activity === "drawing") continue;
    decisions.push({
      activity,
      unproductive: FAILED.test(action) || UNCHANGED.test(event.content ?? ""),
    });
    if (decisions.length >= windowDecisions) break;
  }

  const activityCounts: Record<string, number> = {};
  for (const d of decisions) {
    activityCounts[d.activity] = (activityCounts[d.activity] ?? 0) + 1;
  }

  let currentStreak: RepetitionSummary["currentStreak"] = null;
  if (decisions.length) {
    let count = 1;
    while (count < decisions.length && decisions[count].activity === decisions[0].activity) {
      count++;
    }
    if (count >= 2) currentStreak = { activity: decisions[0].activity, count };
  }

  const used = new Set(decisions.map((d) => d.activity));
  const unusedAvailableActivities = [
    ...new Set(
      availableTools
        .map((tool) => TOOL_ACTIVITY[tool])
        .filter((activity): activity is string => Boolean(activity) && !used.has(activity)),
    ),
  ].sort();

  return {
    windowDecisions: decisions.length,
    activityCounts,
    currentStreak,
    unchangedOrFailed: decisions.filter((d) => d.unproductive).length,
    unusedAvailableActivities,
  };
}

export const REPETITION_GUIDANCE =
  "\nrepetition summarises your own recent behaviour as counts, not events. " +
  "If one activity dominates or recent attempts produced no new information, " +
  "consider whether continuing serves your intention, or whether an unused " +
  "available activity would. Repetition in service of a goal is fine; " +
  "repetition without progress is a signal to reconsider.";
