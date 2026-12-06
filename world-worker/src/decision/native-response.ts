import {budgetFetch, type BudgetEnv} from "../api-budget";

export function nativeTool(name: string, properties: Record<string, unknown>) {
  return {type:"function", name, description:name, strict:true,
    parameters:{type:"object", properties, required:Object.keys(properties), additionalProperties:false}};
}

export function nativePayload(model: string, messages: string[], tools: unknown[]) {
  return {model, input:messages.join("\n\n"), reasoning:{effort:"low"},
    max_output_tokens:2200, tools, tool_choice:"required", parallel_tool_calls:false};
}

type ModelResponse = {
  choices?: {message?: {content?: string}}[];
  output?: {type?:string;name?:string;arguments?:string}[];
  incomplete_details?: {reason?:string};
  usage?: {
    input_tokens?:number;output_tokens?:number;prompt_tokens?:number;completion_tokens?:number;
    input_tokens_details?:{cached_tokens?:number};prompt_tokens_details?:{cached_tokens?:number};
    output_tokens_details?:{reasoning_tokens?:number};completion_tokens_details?:{reasoning_tokens?:number};
  };
};

export async function requestDecision(
  env: BudgetEnv & {OPENAI_API_KEY:string},
  model: string,
  payload: unknown,
  native: boolean,
  onUsage: (usage:Record<string,number>)=>void,
) {
  const response = await budgetFetch(env,"cognition","https://api.openai.com/v1/"+(native?"responses":"chat/completions"),{
    method:"POST",
    headers:{Authorization:`Bearer ${env.OPENAI_API_KEY}`,"Content-Type":"application/json"},
    body:JSON.stringify(payload),
    signal:AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    const detail = await response.json().catch(()=>null) as {error?:{message?:string}}|null;
    throw Error(`Model ${model} returned HTTP ${response.status}: ${(detail?.error?.message||"unknown model error").slice(0,250)}`);
  }
  const data = await response.json() as ModelResponse;
  const u = data.usage;
  if (u) onUsage({
    input_tokens:u.input_tokens??u.prompt_tokens??0,
    cached_input_tokens:u.input_tokens_details?.cached_tokens??u.prompt_tokens_details?.cached_tokens??0,
    output_tokens:u.output_tokens??u.completion_tokens??0,
    reasoning_tokens:u.output_tokens_details?.reasoning_tokens??u.completion_tokens_details?.reasoning_tokens??0,
  });
  const calls=data.output?.filter(o=>o.type==="function_call")??[];
  if (native && calls.length!==1) throw Error("Expected exactly one function call");
  return {data,calls};
}
