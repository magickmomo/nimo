import type { BudgetEnv } from "./api-budget";

export type Env = BudgetEnv & {
  ARCHIVES?: R2Bucket;
  TERMINAL_ENABLED?: string;
  WORKSHOP_WRITER?: Fetcher;
  AGENT_INBOX?: KVNamespace;
  OPENAI_API_KEY: string;
  OPENAI_MODEL?: string;
  AFFECT_SHADOW_ENABLED?: string;
  ORACLE_MODEL?: string;
  KNOWLEDGEABLE_ORACLE?: string;
  ORACLE_DAILY_LIMIT_MICROPOUNDS?: string;
  EXPERIMENT_ACCESS?: string;
  COMPACT_CONTEXT?: string;
  ARTWORK_VISION_MODEL?: string;
  MEMORY_MODEL?: string;
  MEMORY_CONSOLIDATION_ENABLED?: string;
  STRUCTURED_THINKING?: string;
  REFLECTION_COMMITMENTS?: string;
  REFLECTION_FOLLOW_THROUGH?: string;
  SOCIAL_DRAFTS_ENABLED?: string;
  INTENTION_PROGRESS?: string;
  ACTION_SEQUENCES?: string;
  INTEGRATED_ACTION_QUEUE?: string;
  FAST_ACTION_QUEUE?: string;
  DISCOVERY_MARKER_ENABLED?: string;
  WORLD_INTERNAL_SECRET: string;
};
