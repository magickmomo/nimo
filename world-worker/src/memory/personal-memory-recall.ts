import type {MemoryRow} from "./consolidated-memory";
import {describeNeedEvidence,readNeedEvidence,type UrgentNeed} from "./need-evidence";

type RecalledMemory=MemoryRow & {priorityEvidenceId?:number};

export type RecallContext={
  goal:string|null;
  activity:string|null;
  visibleObjectIds:string[];
  availableActions:string[];
  carriedFruits?:string[];
  carriedItems?:string[];
  urgentNeed?:UrgentNeed;
  needs?:string[];
  recent?:string[];
};

const stop = new Set(["about","after","before","could","from","have","into","that","their","there","this","when","with","would"]);
const terms = (text:string) => new Set(
  (text.toLowerCase().match(/[a-z][a-z0-9]{2,}/g)??[]).filter(word=>!stop.has(word)),
);

/** Reserve one existing slot for a supported, useful and actionable observation. */
export function recallNeedEvidence(memories:MemoryRow[],need?:UrgentNeed):RecalledMemory|null{
  if(!need)return null;
  const carried=new Set(need.carried), known=new Set(need.known);
  const candidates=memories.flatMap(memory=>{
    if(memory.status!=="established"||memory.memory_kind==="reflective")return [];
    return readNeedEvidence(memory.need_evidence_json)
      .filter(e=>e.metric===need.metric && (carried.has(e.subjectId)||known.has(e.subjectId)) &&
        (need.improve==="increase"?e.after>e.before:e.after<e.before))
      .map(effect=>({memory,effect,carried:carried.has(effect.subjectId)}));
  });
  candidates.sort((a,b)=>Number(b.carried)-Number(a.carried)||
    b.memory.confidence-a.memory.confidence||b.effect.eventId-a.effect.eventId||a.memory.id-b.memory.id);
  const selected=candidates[0];
  return selected?{...selected.memory,statement:describeNeedEvidence(selected.effect),
    priorityEvidenceId:selected.effect.eventId}:null;
}
/** Rank shared entities and terms from the current decision, with no model call. */
export function selectRelevantMemories(memories:MemoryRow[],context:RecallContext,max=3):RecalledMemory[]{
  const focused = terms([context.goal,context.activity,...context.visibleObjectIds,...(context.carriedFruits??[]),...(context.carriedItems??[])].join(" "));
  const supporting = terms([...context.availableActions,...(context.needs??[]),...(context.recent??[])].join(" "));
  if(max<=0)return [];
  const priority=recallNeedEvidence(memories,context.urgentNeed);
  const ranked=memories.filter(m=>!priority||m.id!==priority.id).map(memory=>{
    const subject = terms(memory.subject);
    const content = terms(memory.statement);
    let score = 0;
    for(const term of new Set([...focused,...supporting])){
      const weight = focused.has(term) ? 3 : 1;
      if(subject.has(term))score+=weight*2;
      if(content.has(term))score+=weight;
    }
    return {memory,score};
  }).filter(hit=>hit.score>0).sort((a,b)=>b.score-a.score).slice(0,max-(priority?1:0)).map(hit=>hit.memory);
  return priority?[priority,...ranked]:ranked;
}
