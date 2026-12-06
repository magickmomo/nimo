import type {MemoryRow} from "./consolidated-memory";
import {measuredFullnessGains} from "./measured-outcome";

export type RecallContext={
  goal:string|null;
  activity:string|null;
  visibleObjectIds:string[];
  availableActions:string[];
  carriedFruits?:string[];
  fullness?:number; // Fraction from 0 (empty) to 1 (full).
  lastSeenFoodSources?:readonly {id:string;fruit:string}[];
  needs?:string[];
  recent?:string[];
};

const stop = new Set(["about","after","before","could","from","have","into","that","their","there","this","when","with","would"]);
const terms = (text:string) => new Set(
  (text.toLowerCase().match(/[a-z][a-z0-9]{2,}/g)??[]).filter(word=>!stop.has(word)),
);

// Widen attention to a verified food lesson, not the available-action policy.
export const CRITICAL_FULLNESS=0.15;
export function criticalFoodRecall(memories:MemoryRow[],context:RecallContext):MemoryRow|null{
  if(context.fullness===undefined || !Number.isFinite(context.fullness) ||
     context.fullness>CRITICAL_FULLNESS)return null;
  const carried=new Set(context.carriedFruits??[]);
  const known=new Set((context.lastSeenFoodSources??[]).map(s=>s.fruit));
  const candidates=memories.flatMap(memory=>{
    if(memory.category!=="food"||memory.status!=="established"||memory.evidence_count<1)return [];
    const measuredGains=measuredFullnessGains(memory.statement);
    const fruit=[...new Set([...carried,...known])].find(name=>
      measuredGains ? measuredGains.has(name) : memory.statement.split(/(?<=[.!?])\s+/).some(sentence=>{
        if(!terms(sentence).has(name))return false;
        return /\b(?:restor\w*|increas\w*|rais\w*|improv\w*|boost\w*|replenish\w*)\b[^.!?]{0,35}\bfullness\b|\b(?:reduc\w*|reliev\w*|eas\w*)\b[^.!?]{0,25}\bhunger\b/i.test(sentence)
          && !/\b(?:not|never|no|cannot|can't|didn't|doesn't|harm\w*|decreas\w*|lower\w+)\b/i.test(sentence);
      })
    );
    return fruit?[{memory,carried:carried.has(fruit)}]:[];
  });
  candidates.sort((a,b)=>Number(b.carried)-Number(a.carried)||
    b.memory.confidence-a.memory.confidence||b.memory.evidence_count-a.memory.evidence_count);
  return candidates[0]?.memory??null;
}

/** Rank shared entities and terms from the current decision, with no model call. */
export function selectRelevantMemories(memories:MemoryRow[],context:RecallContext,max=3):MemoryRow[]{
  const focused = terms([context.goal,context.activity,...context.visibleObjectIds,...(context.carriedFruits??[])].join(" "));
  const supporting = terms([...context.availableActions,...(context.needs??[]),...(context.recent??[])].join(" "));
  if(max<=0)return [];
  const priority=criticalFoodRecall(memories,context);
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
