/** Fixed diagnostics only. Never copy tool names, arguments, or reply text into the code. */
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

export class DecisionFailure extends Error {
  constructor(readonly code:DecisionFailureCode, message:string){super(message);}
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
