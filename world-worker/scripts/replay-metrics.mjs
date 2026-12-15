// Keep only action names and counts. No prompts, targets, message bodies or goals.
export function metrics(steps) {
  const counts={}, goals={started:0,revised:0,completed:0,abandoned:0};
  const milestones={oracleQueued:0,codeSaved:0,sketchFinished:0,documentWritten:0};
  const outputs={ask_oracle:"oracleQueued",write_code_draft:"codeSaved",
    finish_sketch:"sketchFinished",write_document:"documentWritten"};
  let repeated=0, longestRun=0, run=0, previous, meals=0, highFullnessMeals=0;
  let unchangedProjects=0, noteEdits=0, accepted=0;
  for(const s of steps){
    if(s.change)goals[s.change]++;
    if(!s.accepted){run=0;previous=undefined;continue;}
    accepted++;
    counts[s.action]=(counts[s.action]??0)+1;
    if(previous===s.action){repeated++;run++;}else run=1;
    previous=s.action;
    longestRun=Math.max(longestRun,run);
    if(s.action==="eat_fruit"||s.action==="eat_item"){
      meals++;
      if(s.fullness>=80)highFullnessMeals++;
    }
    if(s.event==="PROJECT_UNCHANGED")unchangedProjects++;
    if(s.event==="PROJECT_NOTES_EDITED")noteEdits++;
    if(outputs[s.action])milestones[outputs[s.action]]++;
  }
  return {accepted,counts,distinctActions:Object.keys(counts).length,repeated,longestRun,
    goals,meals,highFullnessMeals,unchangedProjects,noteEdits,milestones,
    outputs:Object.values(milestones).reduce((a,b)=>a+b,0)};
}

export function transition(before,after){
  if(before.currentGoal===after.currentGoal)return null;
  if(after.currentGoal)return before.currentGoal?"revised":"started";
  const update=after.intentionProgress?.lastTransition;
  if(update?.tick!==after.tickCount)return null;
  return update.operation==="complete"?"completed":update.operation==="abandon"?"abandoned":null;
}
