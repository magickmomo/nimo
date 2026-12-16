import {matchingGoalReceipt,milestones,parseContract,type GoalContract,type GoalReceipt,type GoalResolution} from "./bounded-goal";
import type {ActionOutcome} from "../turn/action-outcome";

export type PlanTrigger="goal_closed"|"goal_set_aside"|"three_turns_without_progress"|"project_completed"|"start_of_day"|"no_active_plan";
export type PlannerInput={
  trigger:PlanTrigger;goal:string|null;previousGoal:GoalResolution|null;
  position?:{x:number;y:number};fullness:number;coins:number;projects:{id:number;title:string;objective:string;nextStep:string}[];
  receipts:{id:number;event:string;outcome:string}[];outcomeEvidence:string[];lastOutcome:ActionOutcome|null;
  previousPlan:{goal:string;observedUse:"seen"|"not_seen"}|null;
};
// No provider wiring here. Only the explicit isolated replay hook can run a planner.
export type ReplayPlanner=(input:PlannerInput)=>Promise<unknown>|unknown;
export type GardenPlan={
  goal:string;criteria:GoalContract;projectId:number|null;nextStep:string;lesson:string|null;lessonEvidenceId:number|null;
  trigger:PlanTrigger;createdAt:string;expiresAt:string;
};
export type PlannerState={active:GardenPlan|null;lastAttemptAt:string;lastReason:PlanTrigger;seen:boolean;noProgress?:number;receiptIds?:number[];lastResolution?:GoalResolution;lastEarlyHandoffAt?:string};
export const planGuidance="plan is your own tentative direction, not an order. Use it if it still fits; adapt the next step to current availability. If adopting its goal, use its doneWhen or choose a better finite finish line. The plan itself proves nothing.";

const TTL=24*60*60*1000, RETRY=15*60*1000;
const meaningfulEvents=new Set<string>(Object.values(milestones));
// When Luna never supplied a contract, allow a sparse review anyway. An
// unrelated edit or a walk is not sufficient proof of goal progress. This
// signal requests advice only; it never closes an unbounded goal.
export function plannerStreak(before:string|null,after:string|null,prior:number,event?:string,bounded?:number){
  if(!after||before!==after)return 0;
  if(bounded!==undefined)return bounded;
  return event&&meaningfulEvents.has(event)?0:Math.min(10,prior+1);
}
export function activePlan(state:PlannerState|undefined,now:Date){
  return state?.active&&Date.parse(state.active.expiresAt)>now.getTime()?state.active:null;
}
// Track only receipts produced while this plan is active. Luna may paraphrase
// the goal or never formally adopt it; neither changes the plan's finish line.
export function advancePlan(state:PlannerState,now:Date,receipt:GoalReceipt|undefined,tick:number) {
  const plan=activePlan(state,now);
  const prior=plan?state.receiptIds??[]:[];
  const matched=plan?matchingGoalReceipt(plan.criteria,prior,receipt):undefined;
  const evidence=matched===undefined?prior:[...prior,matched];
  const resolution:GoalResolution|undefined=plan&&matched!==undefined&&evidence.length===plan.criteria.outcomes.length
    ?{goal:plan.goal,status:"completed",evidence,tick}:undefined;
  return {active:resolution?null:plan,receiptIds:resolution?[]:evidence,resolution};
}
export function planForLuna(state:PlannerState|undefined,now:Date){
  const p=activePlan(state,now);
  return p?{goal:p.goal,doneWhen:p.criteria,projectId:p.projectId,nextStep:p.nextStep,
    ...(p.lesson?{lesson:p.lesson}:{}),expiresAt:p.expiresAt,why:p.trigger}:null;
}
function withinPlannerCooldown(timestamp:string|undefined,now:Date) {
  const elapsed=now.getTime()-Date.parse(timestamp??"");
  return Number.isFinite(elapsed)&&elapsed<RETRY;
}

// Only a new engine-confirmed plan completion can spend the exception.
export function earlyCompletionHandoff(prior:PlannerState|undefined,now:Date,
  resolution:GoalResolution|undefined,activeGoal:string|null){
  return resolution?.status==="completed"&&resolution.evidence.length>0&&activeGoal===null&&
    !activePlan(prior,now)&&withinPlannerCooldown(prior?.lastAttemptAt,now)&&
    !withinPlannerCooldown(prior?.lastEarlyHandoffAt,now);
}

export function plannerTrigger(x:{
  now:Date;prior?:PlannerState;resolution?:GoalResolution;
  projectCompleted:boolean;streak:number;previousStreak:number;earlyHandoff?:boolean;
}):PlanTrigger|null {
  const {now,prior,resolution}=x;
  if(withinPlannerCooldown(prior?.lastAttemptAt,now))return x.earlyHandoff?"goal_closed":null;
  if(resolution)return resolution.status==="completed"?"goal_closed":"goal_set_aside";
  if(x.projectCompleted)return "project_completed";
  if(prior&&prior.lastAttemptAt.slice(0,10)!==now.toISOString().slice(0,10))return "start_of_day";
  if(x.streak>=3&&(x.previousStreak<3||prior?.lastReason!=="three_turns_without_progress"))return "three_turns_without_progress";
  if(!activePlan(prior,now))return "no_active_plan";
  return null;
}

const bounded=(x:unknown,n:number)=>typeof x==="string"&&x.trim().length>0&&x.trim().length<=n?x.trim():null;

export function acceptPlan(value:unknown,input:PlannerInput,now:Date):GardenPlan|null{
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const p=value as Record<string,unknown>;
  const goal=bounded(p.goal,150),nextStep=bounded(p.nextStep,140),criteria=parseContract(p.criteria);
  if(!goal||!nextStep||!criteria)return null;
  const projectId=p.projectId===null?null:input.projects.find(project=>project.id===p.projectId)?.id;
  if(projectId===undefined)return null;
  const lesson=p.lesson===null?null:bounded(p.lesson,120);
  if(p.lesson!==null&&!lesson)return null;
  const lessonEvidenceId=lesson?input.receipts.find(receipt=>receipt.id===p.lessonEvidenceId)?.id:null;
  if(lessonEvidenceId===undefined||(!lesson&&p.lessonEvidenceId!==null))return null;
  return {goal,criteria,projectId,nextStep,lesson,lessonEvidenceId,trigger:input.trigger,
    createdAt:now.toISOString(),expiresAt:new Date(now.getTime()+TTL).toISOString()};
}

export async function runReplayPlanner(
  planner:ReplayPlanner,input:PlannerInput,prior:PlannerState|undefined,now:Date,earlyHandoff=false,
):Promise<PlannerState>{
  let result:GardenPlan|null=null;
  try{result=acceptPlan(await planner(input),input,now);}catch{/* A planner error never replaces the actor or its result. */}
  const existing=activePlan(prior,now);
  return {active:result??existing,lastAttemptAt:now.toISOString(),lastReason:input.trigger,
    seen:result?false:existing?prior?.seen??false:false,noProgress:prior?.noProgress??0,
    receiptIds:!result&&existing?prior?.receiptIds??[]:[],lastResolution:prior?.lastResolution,
    lastEarlyHandoffAt:earlyHandoff?now.toISOString():prior?.lastEarlyHandoffAt};
}
