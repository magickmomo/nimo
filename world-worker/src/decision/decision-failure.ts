import {AVAILABLE_TOOLS} from "../world/available-tools";

/** Fixed reason codes only. Never copy arguments or reply text into diagnostics. */
export type DecisionFailureCode =
  | "provider_request_failed" | "provider_http_error" | "provider_response_invalid"
  | "missing_tool_call" | "multiple_tool_calls" | "tool_arguments_invalid"
  | "plan_unavailable" | "plan_first_step_unavailable" | "plan_length_invalid" | "plan_step_invalid"
  | "structured_thought_invalid" | "structured_thought_invalid_fields" | "structured_thought_invalid_text"
  | "reflection_commitment_invalid" | "reflection_follow_through_unavailable"
  | "structured_thought_invalid_evidence" | "structured_thought_unavailable" | "intention_update_invalid"
  | "intention_update_invalid_fields" | "intention_update_invalid_goal" | "intention_update_invalid_evidence"
  | "sketch_input_invalid"
  | "observe_unavailable" | "decision_empty" | "decision_json_invalid" | "decision_validation_failed"
  | "decision_internal_error";

const diagnosticActions=new Set([
  ...AVAILABLE_TOOLS,"travel_to_object","write_code_draft","draft_social_post",
  "propose_discovery_marker","inspect_discovery_marker","confirm_sale","cancel_sale",
  "read_document","search_memory","update_intention","think","remember","request","write_journal","reply",
]);

type FirstStepProblem="action_unavailable"|"enum_mismatch"|"argument_shape"|"choice_invalid";
export type FirstStepDiagnostic={
  rejectionStage:"queue_first_step";
  problem:FirstStepProblem;
  attemptedAction:string;
  field?:string;
  offeredValueCount?:number;
  missingFields?:string[];
  unexpectedFieldCount?:number;
};

export class DecisionFailure extends Error {
  constructor(readonly code:DecisionFailureCode, message:string,readonly diagnostic?:FirstStepDiagnostic){super(message);}
}
export function firstStepDiagnostic(problem:FirstStepProblem,action:unknown,field?:{name:string;count:number},shape?:{missingFields:string[];unexpectedFieldCount:number}):FirstStepDiagnostic {
  return {
    rejectionStage:"queue_first_step",problem,
    attemptedAction:typeof action==="string"&&diagnosticActions.has(action)?action:"unknown",
    // Only pass field names and counts from the trusted tool schema.
    ...(field?{field:field.name,offeredValueCount:field.count}:{}),
    ...(shape??{}),
  };
}
export function failureDiagnostic(error:unknown):FirstStepDiagnostic|undefined {
  return error instanceof DecisionFailure?error.diagnostic:undefined;
}
export function failureReason(error:unknown):DecisionFailureCode {
  return error instanceof DecisionFailure?error.code:"decision_internal_error";
}
export function decisionStage<T>(code:DecisionFailureCode, run:()=>T):T {
  try{return run();}
  catch(error){
    if(error instanceof DecisionFailure)throw error;
    throw new DecisionFailure(code,error instanceof Error?error.message:String(error));
  }
}
