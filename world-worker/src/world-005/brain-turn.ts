import {budgetSnapshot, type BudgetEnv} from "../api-budget";
import {recordProgress, progressAt} from "../intention-progress";
import {consolidatePersonalExperiences,searchHistoricalMemory} from "../memory";
import {gardenDecision} from "./brain";
import {syncTurn} from "./experience";
import {observe} from "./observation";
import {cap,currentFullness,type Save,type Turn} from "./state";
import {runTurn} from "./turn";

export type BrainEnv = {
  WORLD_005_MEMORY?:D1Database;
  W005_OPENAI_API_KEY?:string;
};
export function brainEnv(env:BrainEnv): (BudgetEnv & {OPENAI_API_KEY:string}) | null {
  if (!env.WORLD_005_MEMORY||!env.W005_OPENAI_API_KEY) return null;
  return {
    DB:env.WORLD_005_MEMORY,OPENAI_API_KEY:env.W005_OPENAI_API_KEY,
    API_BUDGET_ENABLED:"true",MEMORY_DAILY_LIMIT_MICROPOUNDS:"40000",MEMORY_MONTHLY_LIMIT_MICROPOUNDS:"160000",
  };
}

export async function syncExperiences(storage:DurableObjectStorage, db:D1Database, save:Save) {
  const through=await storage.get<number>("experience-through")??0;
  for (const turn of save.turns.slice(through)) {
    await syncTurn(db,turn);
    await storage.put("experience-through",turn.appliedVersion);
  }
}

export async function brainTurn(storage:DurableObjectStorage, key:string, save:Save, env:NonNullable<ReturnType<typeof brainEnv>>, id:string) {
  const previous=save.turns.find(turn=>turn.id===id);
  if (previous) {
    if (!await storage.get(`brain-reservation:${id}`)) throw Error("Turn ID is already in use");
    await syncExperiences(storage,env.DB,save);
    return {trace:previous,replayed:true,version:save.version};
  }
  const attempts=await storage.get<number>("brain-attempts")??0;
  if (attempts>=cap||save.turns.length>=cap) throw Error("Manual experiment limit reached");
  if (await storage.get(`brain-reservation:${id}`)) throw Error("This decision was already attempted; inspect its audit before retrying with a new ID");
  await syncExperiences(storage,env.DB,save);
  await storage.transaction(async txn=>{
    await txn.put("brain-attempts",attempts+1);
    await txn.put(`brain-reservation:${id}`,true);
  });
  const audit:{request?:unknown;usage?:Record<string,number>;error?:string}={};
  const now=Date.now();
  let next:Save;
  let trace:Turn;
  try {
    const decision=await gardenDecision(env,save,id,now,audit);
    if (decision.command) {
      ({state:next,trace}=runTurn(save,decision.command,Date.now(),Math.random));
    } else {
      const {mental,update}=decision;
      if (!mental) throw Error("Empty decision");
      let content=update?.reason??decision.text??"";
      if (mental==="search_memory") content=JSON.stringify(await searchHistoricalMemory(env.DB,content,["memory","episodic"]));
      next=structuredClone(save);
      next.version++;
      next.fullness=currentFullness(save,now);
      next.fullnessAt=now;
      const observation=observe(save,now);
      trace={id,at:now,observationVersion:save.version,appliedVersion:next.version,
        input:{position:observation.position,offeredActions:observation.actions},selected:mental,
        applied:true,outcome:content,mental:{action:mental,text:content},route:[],
        delta:{coins:0,water:0,expanded:false}};
      next.turns.push(trace);
      if (update) next.cognitive.intention=update.goal;
    }
    const before=save.cognitive.intention;
    next.intentionProgress=recordProgress(progressAt(save.intentionProgress,before,save.version,[]),
      before,next.cognitive.intention,next.version,trace.mental?null:{
        action:decision.command?.choice.name??"",eventId:next.version,status:trace.applied?"observed":"failed",
        outcome:trace.outcome.slice(0,160),
      },decision.update);
    await storage.transaction(async txn=>{
      await txn.put(key,next);
      await txn.put(`brain-audit:${id}`,audit);
    });
  } catch (e) {
    audit.error=e instanceof Error?e.message:"Decision failed";
    await storage.put(`brain-audit:${id}`,audit);
    throw e;
  }
  await syncExperiences(storage,env.DB,next);
  return {trace,replayed:false,version:next.version};
}

export async function brainStatus(env:NonNullable<ReturnType<typeof brainEnv>>) {
  const [budget,counts]=await Promise.all([
    budgetSnapshot(env.DB),
    env.DB.prepare(`SELECT (SELECT count(*) FROM events WHERE action='WRITE_JOURNAL') AS journal,
      (SELECT count(*) FROM episodic_memory) AS episodic,
      (SELECT count(*) FROM object_observations) AS object,
      (SELECT count(*) FROM consolidated_memories_v2 WHERE memory_kind='semantic') AS semantic,
      (SELECT count(*) FROM consolidated_memories_v2 WHERE memory_kind='reflective') AS reflective`).first(),
  ]);
  return {budget,counts};
}

export {consolidatePersonalExperiences};
