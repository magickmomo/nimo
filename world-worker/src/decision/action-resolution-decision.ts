import {budgetFetch,BudgetBlocked,type BudgetEnv} from "../api-budget";
import type {ActionMenu} from "../action-menu";
import {actionDecision} from "./action-sequence";
import {DecisionFailure,decisionStage} from "./decision-failure";
import {resolveAction,resolveChoice,type PendingActionResolution} from "./action-resolution";

type ResolutionEnv=BudgetEnv & {OPENAI_API_KEY:string;OPENAI_MODEL?:string};
type Hooks={onRequest:(payload:unknown)=>void;onUsage:(usage:Record<string,number>)=>void};

// Replaces the normal decision request on the next eligible turn, not an
// additional call in the selecting turn. Only the allowed options are sent.
export async function decideActionResolution(env:ResolutionEnv,pending:PendingActionResolution,menu:ActionMenu,
  goal:string|null,hooks:Hooks){
  const current=resolveAction(pending,menu);
  if(current.status==="blocked")return actionDecision({name:"cancel_action_resolution",reason:"unavailable"},goal);
  if(current.status==="ready")return {...actionDecision(current.tool,goal),actionResolutionConfirmed:true as const};
  const choice=await requestChoice(env,current.question,current.options,goal,hooks);
  const tool=decisionStage("plan_step_invalid",()=>resolveChoice(current.options,choice));
  return tool?{...actionDecision(tool,goal),actionResolutionConfirmed:true as const}:actionDecision({name:"cancel_action_resolution",reason:"cancelled"},goal);
}

// A shop quote is a pending interaction, not an ordinary action menu. Even
// one remaining item must be confirmed explicitly; a stale quote closes with
// a recorded cancellation, never a new normal action.
export async function decideSaleResolution(env:ResolutionEnv,menu:ActionMenu,goal:string|null,hooks:Hooks,criticalFullness=false){
  const quote=menu.saleQuote;
  if(!quote||quote.max<1)return actionDecision({name:"cancel_sale"},goal);
  const options=Array.from({length:quote.max},(_,i)=>({id:String(i+1),label:`Sell ${i+1} × ${quote.item} for ${(i+1)*quote.price} coins`,tool:{name:"confirm_sale" as const,quantity:i+1}}));
  const choice=await requestChoice(env,`How many ${quote.item} should I sell? ${quote.price} coin(s) each.`+(criticalFullness?" Fullness is critical; I can cancel to attend to it.":""),options,goal,hooks);
  const tool=decisionStage("plan_step_invalid",()=>resolveChoice(options,choice));
  return actionDecision(tool??{name:"cancel_sale"},goal);
}

async function requestChoice(env:ResolutionEnv,question:string,options:readonly {id:string;label:string}[],goal:string|null,hooks:Hooks){
  const model=env.OPENAI_MODEL||"gpt-6-luna";
  const reasoning=/^gpt-(?:5|6)(?:[.-]|$)/.test(model);
  const schema={type:"object",properties:{choice:{type:"string",enum:[...options.map(v=>v.id),"cancel"]}},
    required:["choice"],additionalProperties:false};
  const prompt=JSON.stringify({question,goal,options:options.map(({id,label})=>({id,label})),cancel:"Cancel this action."});
  const instruction="You are Nimo. Continue your selected action by choosing one offered option, or cancel. Do not choose another action.";
  const payload=reasoning?{model,input:instruction+"\n"+prompt,reasoning:{effort:"low"},max_output_tokens:1000,
    tools:[{type:"function",name:"resolve_action",strict:true,parameters:schema}],tool_choice:"required",parallel_tool_calls:false}
    :{model,messages:[{role:"system",content:instruction},{role:"user",content:prompt}],max_tokens:200,
      response_format:{type:"json_schema",json_schema:{name:"resolve_action",strict:true,schema}}};
  hooks.onRequest(payload);
  let res:Response;
  try{res=await budgetFetch(env,"cognition","https://api.openai.com/v1/"+(reasoning?"responses":"chat/completions"),
    {method:"POST",headers:{Authorization:"Bearer "+env.OPENAI_API_KEY,"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(60000)});}
  catch(error){if(error instanceof BudgetBlocked)throw error;throw new DecisionFailure("provider_request_failed","Action choice request failed");}
  if(!res.ok)throw new DecisionFailure("provider_http_error","Action choice returned HTTP "+res.status);
  const data=await res.json().catch(()=>{throw new DecisionFailure("provider_response_invalid","Invalid action choice response");}) as {
    status?:string;output?:{type?:string;name?:string;arguments?:string}[];choices?:{message?:{content?:string}}[];
    usage?:{input_tokens?:number;output_tokens?:number;prompt_tokens?:number;completion_tokens?:number;
      input_tokens_details?:{cached_tokens?:number};output_tokens_details?:{reasoning_tokens?:number}}
  };
  if(data.usage)hooks.onUsage({input_tokens:data.usage.input_tokens??data.usage.prompt_tokens??0,
    output_tokens:data.usage.output_tokens??data.usage.completion_tokens??0,
    cached_input_tokens:data.usage.input_tokens_details?.cached_tokens??0,reasoning_tokens:data.usage.output_tokens_details?.reasoning_tokens??0});
  const calls=data.output?.filter(o=>o.type==="function_call")??[];
  if(reasoning&&(data.status==="incomplete"||calls.length!==1||calls[0].name!=="resolve_action"))
    throw new DecisionFailure("missing_tool_call","Expected exactly one action choice");
  return decisionStage("tool_arguments_invalid",()=>JSON.parse((reasoning?calls[0].arguments:data.choices?.[0]?.message?.content)??"{}").choice);
}
