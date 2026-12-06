// Public contract for the memory feature. Internal modules import their direct dependencies.
export { buildExperienceContext, type ExperienceEvent } from "./experience-context";
export { recordExperience, recentExperiences, type VerifiedOutcome } from "./experience-evaluator";
export { consolidatedMemories, memoryEvidence, recallMemories, recallEvidenceIds } from "./consolidated-memory";
export { inspectAndRemember, objectMemory, saveObjectNote } from "./object-memory";
export { searchHistoricalMemory } from "./historical-memory";
export { consolidatePersonalExperiences } from "./personal-memory-consolidation";
export { CRITICAL_FULLNESS, selectRelevantMemories } from "./personal-memory-recall";
export { eligibleEvent } from "./validate-memory-proposals";
export { describeMeal } from "./measured-outcome";
