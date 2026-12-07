// Only project the exact engine-generated meal record. Leave older unmeasured
// records and model-authored claims alone; the stored journal is not changed.
export function mealOutcomeForDecision(outcome:string):string {
  const measured=/^Ate ([a-z][a-z0-9_-]{0,31}) fruit\. Fullness (\d{1,3}(?:\.\d{1,2})?)% → (\d{1,3}(?:\.\d{1,2})?)% \([+-]?\d{1,3}(?:\.\d{1,2})? percentage points\)\.( The meter reached a boundary; the underlying change may be larger\.)?$/.exec(outcome);
  if(!measured)return outcome;
  const [,fruit,before,after,boundary]=measured;
  const change=Math.round((Number(after)-Number(before))*100)/100;
  const name=fruit[0].toUpperCase()+fruit.slice(1)+" fruit";
  if(change===0)return `Fullness stayed at ${after}% after eating ${fruit} fruit.`;
  return `${name} ${change>0?"raised":"lowered"} fullness by ${Math.abs(change)} points${boundary?` to ${after}%`:""}.`;
}
