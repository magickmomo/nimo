// Public contract for the memory feature. Internal modules import their direct dependencies.
export { buildExperienceContext, type ExperienceEvent } from "./experience-context";
export { recordExperience, recentExperiences, type VerifiedOutcome } from "./experience-evaluator";
export { MAX_ACTIVE_MEMORIES, consolidatedMemories, memoryEvidence, recallMemories, recallEvidenceIds } from "./consolidated-memory";
export { inspectAndRemember, objectMemory, saveObjectNote } from "./object-memory";
export { searchHistoricalMemory } from "./historical-memory";
export { consolidatePersonalExperiences } from "./personal-memory-consolidation";
export { selectRelevantMemories } from "./personal-memory-recall";
export { isCriticalFullness, readNeedEvidence, type NeedEffect, type UrgentNeed } from "./need-evidence";
export { eligibleEvent } from "./validate-memory-proposals";
export { describeMeal } from "./measured-outcome";
export { rememberActionOutcome } from "./action-evidence";
export { actionOutcomeFacts, actionEvidenceQuery, recallActionOutcomes, type OutcomeRecallContext } from "./action-outcome-recall";

export {reviewDurableMemories} from "./durable-memory";
