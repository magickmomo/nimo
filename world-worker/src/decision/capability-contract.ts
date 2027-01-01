/**
 * Compile-time facets for domain contracts. These are not a new runtime
 * dispatcher: use only the facets a domain needs and keep state/identity typed.
 * A null blocker means feasible from the supplied observation, NOT committed.
 */
/** Structured observation for capabilities with temporary resource limits. */
export type CapabilityAvailability =
  | {status:"available"}
  | {status:"blocked";reason:string}
  | {status:"temporarily_unavailable";reason:string;resetAt?:string};
export type CapabilityBlocker = string | null;
export type CapabilityPreflight<Action, Target, Observation> =
  (action: Action, target: Target, observation: Observation) => CapabilityBlocker;

/** Matches an observed, committed receipt; never treat a plan as evidence. */
export type CapabilityEvidenceMatcher<Requirement, Receipt, Context> =
  (requirement: Requirement, receipt: Receipt, context: Context) => boolean;

/** Later requirements may be bound only from a trusted committed receipt. */
export type CapabilityReceiptBinding<Requirement, Receipt> =
  <T extends Requirement>(requirements: readonly T[], index: number, receipt: Receipt) => T[];

/** Type-only conformance assertion for concrete domain implementations. */
export type ConformsTo<Expected, Actual extends Expected> = Actual;
