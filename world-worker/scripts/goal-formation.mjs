// Only the experiment's outbound request is changed. Exactly the same Worker
// validates actions, persists the goal, attributes evidence and closes the goal.
export const formationArms=["control","optional","required","reflective"];
const guidance={
  optional:"Consider whether to set a finite goal of your own now. You may use update_intention with operation set and doneWhen, or continue without one.",
  required:"Before discretionary activity, set one finite goal of your own now with update_intention, operation set. State its observable finish in doneWhen. Use next=[] and goalAssessment=null.",
  reflective:"Consider what remains unresolved or interesting in your experiences, what you could learn or make, and your needs. Decide whether to adopt a finite goal of your own. You may use update_intention with operation set and doneWhen, or continue without one.",
};
export function formationRequest(req,context,arm){
  if(!Object.hasOwn(guidance,arm)||context.currentIntention||!context.goalCompletion||
    context.pendingIntent||context.criticalNeed||context.priorityMode==="high")return false;
  const props=req.tools[0].parameters.properties;
  const set=props.now.anyOf.find(v=>v.properties.action?.enum?.includes("update_intention"));
  if(!set)return false;
  const split=req.input.indexOf("\n\n{");
  if(split<0)throw Error("Expected production decision context");
  let instructions=req.input.slice(0,split);
  if(arm==="required"){
    instructions=instructions.replace("Goals are optional and revisable.","Goals are revisable.");
    props.now.anyOf=[set];
    set.properties.operation.enum=["set"];
    set.properties.goal={type:"string",minLength:1,maxLength:180};
    props.doneWhen={type:"string",minLength:1,maxLength:160};
    props.next.maxItems=0;
  }
  req.input=instructions+"\n"+guidance[arm]+req.input.slice(split);
  return true;
}

// Strict subset of closures. A cited event must come from a successful
// step during this goal. This checks provenance, not semantic relevance.
export function cycleTracker(){
  let active=null;
  const cycles=[];
  return {
    cycles,
    observe({before,after,step,outcome,index}){
      const change=after.intentionProgress?.lastTransition;
      if(before.currentGoal!==after.currentGoal){
        if(active){
          const ids=change?.tick===after.tickCount&&change.operation==="complete"?change.evidenceEventIds:[];
          active.record.end=index;
          active.record.exit=after.currentGoal?"revision":ids.length?"complete":"other";
          active.record.evidence=ids.map(id=>active.events.get(id)).filter(Boolean);
        }
        active=null;
        if(after.currentGoal&&!step.queued&&after.experimentGoalReview?.criteria){
          const record={start:index,revision:!!before.currentGoal,exit:"open",evidence:[]};
          cycles.push(record);
          active={record,events:new Map()};
        }
      }
      if(active&&step.accepted&&outcome?.eventId)active.events.set(outcome.eventId,step.action);
    },
  };
}
