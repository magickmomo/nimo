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
  ...AVAILABLE_TOOLS,"draw_program","travel_to_object","write_code_draft","draft_social_post",
  "propose_discovery_marker","inspect_discovery_marker","confirm_sale","cancel_sale",
  "read_document","search_memory","update_intention","think","remember","request","write_journal","reply",
  "manage_website","manage_tool","run_tool","eat_fruit",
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

// Only validator-owned literal constraints may cross the privacy boundary.
export class DecisionValidationError extends Error {}
export type ValidationDiagnostic={
  rejectionStage:"decision_validation";
  problem:"validation_failed";
  attemptedAction:string;
  reasonCode:DecisionFailureCode;
  constraint:string;
};
export type DecisionRejection=FirstStepDiagnostic|ValidationDiagnostic;
const safeAction=(action:unknown)=>typeof action==="string"&&diagnosticActions.has(action)?action:"unknown";
const repairConstraints:Partial<Record<DecisionFailureCode,string>>={
  decision_validation_failed:"Use a valid action and satisfy its input limits.",
  tool_arguments_invalid:"Use the required structured arguments exactly.",
  plan_first_step_unavailable:"Choose a currently offered action and target.",
  plan_step_invalid:"Choose a currently offered action and valid arguments.",
  plan_unavailable:"Choose one action from the current schema.",
  plan_length_invalid:"Choose a single action; leave next empty.",
  missing_tool_call:"Return exactly one offered tool call.",
  multiple_tool_calls:"Return exactly one offered tool call.",
  observe_unavailable:"Choose a currently offered action.",
  decision_empty:"Return one nonempty decision.",
  decision_json_invalid:"Return the structured decision required by the schema.",
  structured_thought_invalid:"Use the current THINK schema.",
  structured_thought_invalid_fields:"Use the offered THINK fields.",
  structured_thought_invalid_text:"Keep the assessment and next step within their limits.",
  structured_thought_invalid_evidence:"Cite only current offered evidence IDs, or omit citations as allowed.",
  structured_thought_unavailable:"Choose another offered action.",
  reflection_commitment_invalid:"Use a valid commitment or leave it null.",
  reflection_follow_through_unavailable:"Choose a currently offered action.",
  intention_update_invalid:"Use an offered intention operation.",
  intention_update_invalid_fields:"Use the current intention schema.",
  intention_update_invalid_goal:"Revise, abandon or complete only an existing intention; set a new one when none exists.",
  intention_update_invalid_evidence:"Cite only current verified evidence.",
  sketch_input_invalid:"Check the sketch's ID and drawing input constraints.",
};
const actionConstraints:Readonly<Record<string,string>>={
  manage_website:"Choose an offered website operation with the required arguments; set unused fields to null.",
  manage_tool:"Use a valid utility ID and the arguments required by the offered operation.",
  run_tool:"Choose a registered utility ID.",
  write_code_draft:"Use a valid slug and bounded website files.",
  draft_social_post:"Use a valid caption of at most 300 characters and a finished sketch ID or null.",
};
export function validationDiagnostic(code:DecisionFailureCode,action:unknown,error?:unknown):ValidationDiagnostic|undefined {
  const base=repairConstraints[code];
  if(!base)return;
  const attemptedAction=safeAction(action);
  return {rejectionStage:"decision_validation",problem:"validation_failed",attemptedAction,reasonCode:code,
    constraint:code==="decision_validation_failed"?(error instanceof DecisionValidationError?error.message:actionConstraints[attemptedAction]??base):base};
}
export class DecisionFailure extends Error {
  constructor(readonly code:DecisionFailureCode, message:string,readonly diagnostic?:DecisionRejection){super(message);}
}
export function firstStepDiagnostic(problem:FirstStepProblem,action:unknown,field?:{name:string;count:number},shape?:{missingFields:string[];unexpectedFieldCount:number}):FirstStepDiagnostic {
  return {
    rejectionStage:"queue_first_step",problem,
    attemptedAction:safeAction(action),
    // Only pass field names and counts from the trusted tool schema.
    ...(field?{field:field.name,offeredValueCount:field.count}:{}),
    ...(shape??{}),
  };
}
export function failureDiagnostic(error:unknown):DecisionRejection|undefined {
  return error instanceof DecisionFailure?error.diagnostic??validationDiagnostic(error.code,undefined):undefined;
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
