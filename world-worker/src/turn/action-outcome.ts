import {itemDefinition,type ItemKind} from "../../../shared/world-model/item-registry";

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
  | { result: "applied"; changes: OutcomeChange[]; transitions?: {fact:string;before:string;after:string}[] }
  | { result: "blocked"; condition: string; missing?:number }
);

/** Only expected, measured world-state blockers should use this exception. */
export class ActionBlocked extends Error {
  constructor(message: string, readonly outcome: ActionOutcome & {result:"blocked"}) {
    super(message);
  }
}

export function mealActionOutcome(target: string, before: number, after: number, censored: boolean, action:"eat_fruit"|"eat_item"="eat_fruit"): ActionOutcome {
  return {action,target,result:"applied",changes:[
    {metric:"fullness",before,after,delta:Math.round((after-before)*100)/100,censored},
  ]};
}


/** Called only after a purchase transaction has committed. */
export function purchaseActionOutcome(target:string,coins:number,slots:number):ActionOutcome {
  return {action:"buy_item",target,result:"applied",changes:[
    {metric:"coins",delta:-coins},
    ...(slots>0?[{metric:"items" as const,delta:1},{metric:"bagSlotsFree" as const,delta:-slots}]:[]),
  ],...(slots===0?{transitions:[{fact:"ownership",before:"not_owned",after:"owned"}]}:{})};
}

/** Only after a verified deletion. Inventory revisions are not units removed. */
export function discardActionOutcome(action:"discard_fruit"|"discard_wildflower",target:ItemKind):ActionOutcome {
  return {action,target,result:"applied",changes:[
    {metric:"items",delta:-1},
    {metric:"bagSlotsFree",delta:itemDefinition(target).slotCost},
  ]};
}
