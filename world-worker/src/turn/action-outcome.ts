/** Engine observations, never model predictions, preferences, or error-text parsing. */
export type OutcomeChange = {
  metric: "fullness" | "bagSlotsFree" | "coins" | "items";
  delta: number;
  before?: number;
  after?: number;
  censored?: boolean;
};

export type ActionOutcome = {
  action: string;
  target: string;
  location?: string;
} & (
  | { result: "applied"; changes: OutcomeChange[] }
  | { result: "blocked"; condition: string }
);

/** Only expected, measured world-state blockers should use this exception. */
export class ActionBlocked extends Error {
  constructor(message: string, readonly outcome: ActionOutcome & {result:"blocked"}) {
    super(message);
  }
}

export function mealActionOutcome(fruit: string, before: number, after: number, censored: boolean): ActionOutcome {
  return {action:"eat_fruit",target:fruit,result:"applied",changes:[
    {metric:"fullness",before,after,delta:Math.round((after-before)*100)/100,censored},
  ]};
}
