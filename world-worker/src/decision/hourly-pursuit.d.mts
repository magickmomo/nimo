import type {EntityRef} from "./entity-identity";
export type Proof={events:{action:string;contains:string|null;revision?:number;websiteRevision?:string}[];minimumFullness:number|null;minimumCoins:number|null;maximumBagUsed:number|null};
export type Selected={type:"problem"|"interest";goal:string;why:string;successCriteria:string[];firstStep:string;completionProof:Proof|null};
export const HOUR_MS:number;
export const successEvents:readonly string[];
export function planningContext(context:Record<string,unknown>):Record<string,unknown>;
export function compactBrowserPlanner(context:Record<string,unknown>,allowDocuments?:boolean):Record<string,unknown>;
export function plannerRequest(context:Record<string,unknown>,allowDocuments?:boolean):Record<string,unknown>;
export function validatePlan(plan:unknown,allowDocuments?:boolean,allowDryRun?:boolean,websites?:boolean,browser?:boolean,worldEditing?:boolean,stableWebsites?:boolean):Selected;
export function validatePlanForContext(plan:unknown,context:Record<string,unknown>,allowDocuments?:boolean):Selected;
export function matchesCompletionEvent(requirement:Proof["events"][number],event:{kind:string;action:string|null;content:string;entities?:EntityRef[];websiteReceipt?:import("./receipt-identity-store").WebsiteReceiptIdentity},raw:Record<string,unknown>):boolean;

export function bindSelectedEntities(selected:Selected,raw:Record<string,unknown>):Selected;
export function pinReceipt(requirements:Proof["events"],index:number,event:{action:string|null;content:string;entities?:EntityRef[];websiteReceipt?:import("./receipt-identity-store").WebsiteReceiptIdentity}):Proof["events"];


export type PursuitProgress={verifiedMilestones?:{matched:number;required:number};nextMilestone?:{action:string;target:string|null;condition?:string};firstStep?:string};
export function projectPursuitProgress(proof:Proof|null,matched:number,raw:Record<string,unknown>,requirements?:Proof["events"]):PursuitProgress;
export function currentMilestoneCondition(requirement:Proof["events"][number]|undefined,raw:Record<string,unknown>):string|undefined;
