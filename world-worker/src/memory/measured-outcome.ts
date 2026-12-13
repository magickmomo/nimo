// A completed tool call and the change it caused are different facts.
type PercentageChange = { metric: string; before: number; after: number; censored?: boolean };
export type MealObservation = ({fruit:string;item?:never}|{item:string;fruit?:never}) & { beforeFullness: number; afterFullness: number; censored: boolean };

export function describePercentageChange({metric,before,after,censored}: PercentageChange): string {
  const round = (n: number) => Math.round(n*100)/100;
  const change = round(after-before);
  return `${metric} ${round(before)}% → ${round(after)}% (${change>0?"+":""}${change} percentage points).`+
    (censored ? " The meter reached a boundary; the underlying change may be larger." : "");
}

export function describeMeal({fruit,item,beforeFullness,afterFullness,censored}: MealObservation): string {
  return `Ate ${item??fruit+" fruit"}. `+describePercentageChange({
    metric:"Fullness",before:beforeFullness,after:afterFullness,censored,
  });
}

export function readMealObservation(raw?: string|null): MealObservation|undefined {
  if(!raw)return;
  try {
    const data:unknown=JSON.parse(raw);
    if(typeof data!=="object"||!data)return;
    const {fruit,item,beforeFullness,afterFullness,censored}=data as Partial<MealObservation>;
    const valid = (n: unknown): n is number => typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=100;
    const subject=item??fruit;
    if((item!==undefined&&fruit!==undefined)||typeof subject!=="string"||!/^[a-z][a-z0-9_-]{0,31}$/i.test(subject)||
      !valid(beforeFullness)||!valid(afterFullness)||typeof censored!=="boolean")return;
    return {...(item!==undefined?{item:subject}:{fruit:subject}),beforeFullness,afterFullness,censored};
  }catch{return;}
}
