// Outcome families, not action names: travel and note edits don't count as follow-through.
const useful=new Map(Object.entries({
  RESTED:"rest",TERMINAL_DRAFT_SAVED:"terminal",
  SKETCH_STARTED:"art",SKETCH_DRAWN:"art",SKETCH_FINISHED:"art",GALLERY_ARTWORK_HUNG:"art",
  PICK_OK:"foraging",FLOWERS_PICKED:"foraging",
  PLANT_SEED_OK:"gardening",WATER_PLOT_OK:"gardening",HARVEST_CROP_OK:"gardening",
  SELL_ITEM_OK:"shop",BUY_OK:"shop",EAT_OK:"food",
}));
export function score(steps,entries,planCalls) {
  let verifiedActorClosures=0,verifiedPlanClosures=0,stalls=0,followThrough=0,unobservedAfterClosure=0;
  let failedActions=0,criticalFullnessSteps=0,longestSameAction=0,streak=0,previous=null;
  const episodes=[];
  const families=s=>s.events.filter(e=>!(s.abandonedSketch&&e==="SKETCH_FINISHED"))
    .map(e=>useful.get(e)).filter(Boolean);
  for(const [i,s] of steps.entries()){
    const closure=s.closed==="completed"||s.planClosed;
    if(s.closed==="completed")verifiedActorClosures++;
    if(s.planClosed)verifiedPlanClosures++;
    if(s.closed==="stalled")stalls++;
    if(s.failed)failedActions++;
    if(s.fullness<=15)criticalFullnessSteps++;
    if(s.action) {
      streak=s.action===previous?streak+1:1;previous=s.action;
      longestSameAction=Math.max(streak,longestSameAction);
    }
    if(!closure)continue;
    const family=families(s)[0];
    const next=steps.slice(i+1).filter(n=>n.turn>s.turn&&n.turn<=s.turn+5);
    // A different verified activity within five decisions, not just a new goal label.
    const switched=family&&next.find(n=>!n.failed&&families(n).some(value=>value!==family));
    if(switched)followThrough++;
    const comparable=Boolean(family&&(next.some(n=>n.turn===s.turn+5)||switched));
    if(!comparable)unobservedAfterClosure++;
    episodes.push({turn:s.turn,family:family??null,nextDifferentTurn:switched?.turn??null,comparable});
  }
  const decisionErrors=entries.filter(r=>r.status==="model_error").length;
  const recordedCost=[...entries,...planCalls].reduce((sum,r)=>sum+(r.cost??0),0);
  const settled=[...entries,...planCalls].every(r=>Number.isSafeInteger(r.cost));
  return {verifiedActorClosures,verifiedPlanClosures,uniqueClosureSteps:episodes.length,stalls,followThrough,
    unobservedAfterClosure,episodes,failedActions,decisionErrors,criticalFullnessSteps,longestSameAction,
    recordedCostMicroGBP:recordedCost,
    costPerClosureMicroGBP:episodes.length&&settled?Math.round(recordedCost/episodes.length):null};
}
