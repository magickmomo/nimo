import type {RestPause,RestRecap} from "../turn/rest-energy";
import type {BoundedGoal,GoalResolution} from "../decision/bounded-goal";
import type {DecisionTool} from "../decision-schema";
import type {ActionSequence} from "../decision/action-sequence";
import { updateEmotions, type WorldState as BaseWorldState } from "../../../shared/world-model/world";
import type { SaleQuote } from "../garden";
import type { IntentionProgress } from "../intention-progress";

import type {StockReading} from "../stock-knowledge";
import type {InterestThread} from "../decision/interest-thread";
import type {GoalOrigin} from "../decision/goal-origin";

export type WorldState = BaseWorldState & {restPause?:RestPause;lastRestRecap?:RestRecap;boundedGoal?:BoundedGoal|null;lastBoundedGoal?:GoalResolution;goalOrigin?:GoalOrigin & {goal:string};interestThread?:InterestThread;stockReading?:StockReading;lastInterestTransition?:{tick:number;kind:"saved"|"resumed"|"parked"|"completed"|"stalled"|"resumed_completed"};retryOfferedActions?:true;flowerPickBagBlocked?:true;intentionProgress?:IntentionProgress;lastSocialDraftDay?:string;lastTerminalDraftDay?:string;lastTerminalAttemptDay?:string;lastSocialInvitationDay?:string;saleQuote?:SaleQuote;actionSequence?:ActionSequence;lastActionPlan?:{at:string;steps:DecisionTool[]};actionQueueStats?:{queuedCompleted:number;threeCompleted:number;lastAction:string;at:string}};
type WorldRow = { id: number; state: string; next_tick: string };

export async function getWorld(db: D1Database): Promise<{ state: WorldState; next_tick: string }> {
  const row = await db.prepare("SELECT id,state,next_tick FROM world WHERE id = 1").first<WorldRow>();
  if (!row) throw new Error("World not initialised. Run migrations.");
  const state = JSON.parse(row.state) as WorldState;
  delete (state as WorldState & {beliefs?:unknown}).beliefs;
  // Older D1 worlds lack hunger; preserve existing energy, happiness and boredom.
  state.emotions = updateEmotions(state.emotions, 0, new Date().getUTCHours());
  return { state, next_tick: row.next_tick };
}
