export type Proof={events:{action:string;contains:string|null}[];minimumFullness:number|null;minimumCoins:number|null;maximumBagUsed:number|null};
export type Selected={type:"problem"|"interest";goal:string;why:string;successCriteria:string[];firstStep:string;completionProof:Proof|null};
export const HOUR_MS:number;
export const successEvents:readonly string[];
export function planningContext(context:Record<string,unknown>):Record<string,unknown>;
export function compactBrowserPlanner(context:Record<string,unknown>):Record<string,unknown>;
export function plannerRequest(context:Record<string,unknown>,allowDocuments?:boolean):Record<string,unknown>;
export function validatePlan(plan:unknown,allowDocuments?:boolean,allowDryRun?:boolean,websites?:boolean,browser?:boolean,worldEditing?:boolean,landExpansion?:boolean):Selected;
export function matchesCompletionEvent(requirement:Proof["events"][number],event:{kind:string;action:string|null;content:string},raw:Record<string,unknown>):boolean;
