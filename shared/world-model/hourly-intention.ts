/** Owner-facing hourly planner status; never the full planner/audit record. */
export type HourlyIntentionView = {
  startedAt: number;
  expiresAt: number;
  status: "attempted" | "active" | "completed" | "expired" | "failed" | "deferred";
  goal: string | null;
  type: "problem" | "interest" | null;
  why: string | null;
  successCriteria: string[];
  firstStep: string | null;
  matchedEvents: number;
  requiredEvents: number | null;
};
