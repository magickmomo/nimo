// A completed tool call and the change it caused are different facts.
type PercentageChange = { metric: string; before: number; after: number; censored?: boolean };
export type MealObservation = { fruit: string; beforeFullness: number; afterFullness: number; censored: boolean };

export function describePercentageChange({metric,before,after,censored}: PercentageChange): string {
  const round = (n: number) => Math.round(n*100)/100;
  const change = round(after-before);
  return `${metric} ${round(before)}% → ${round(after)}% (${change>0?"+":""}${change} percentage points).`+
    (censored ? " The meter reached a boundary; the underlying change may be larger." : "");
}

export function describeMeal({fruit,beforeFullness,afterFullness,censored}: MealObservation): string {
  return `Ate ${fruit} fruit. `+describePercentageChange({
    metric:"Fullness",before:beforeFullness,after:afterFullness,censored,
  });
}

// Decision-time recall reads existing consolidated records without another evidence query.
export function measuredFullnessGains(statement: string): Set<string>|null {
  const meals = /(?:^|(?<=\.\s))Ate ([a-z][a-z0-9_-]{0,31}) fruit\. Fullness (\d+(?:\.\d+)?)% → (\d+(?:\.\d+)?)% \(([+-]?\d+(?:\.\d+)?) percentage points\)\./gi;
  let gained: Set<string>|null = null;
  for(const [,fruit,before,after,delta] of statement.matchAll(meals)){
    gained ??= new Set();
    if(+after>+before && +after<=100 && +delta>0)gained.add(fruit.toLowerCase());
  }
  return gained;
}

export function readMealObservation(raw?: string|null): MealObservation|undefined {
  if(!raw)return;
  try {
    const data:unknown=JSON.parse(raw);
    if(typeof data!=="object"||!data)return;
    const {fruit,beforeFullness,afterFullness,censored}=data as Partial<MealObservation>;
    const valid = (n: unknown): n is number => typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=100;
    if(typeof fruit!=="string"||!/^[a-z][a-z0-9_-]{0,31}$/i.test(fruit)||
      !valid(beforeFullness)||!valid(afterFullness)||typeof censored!=="boolean")return;
    return {fruit,beforeFullness,afterFullness,censored};
  }catch{return;}
}
