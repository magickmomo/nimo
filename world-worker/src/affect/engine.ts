// E03A: pure, deterministic affect dynamics. No I/O or model calls.
export type PAD = { pleasure: number; arousal: number; dominance: number };
export type Appraisal = { surprise: number; friction: number; agency: number; novelty: number };
export type AffectState = { tick: number; updatedAt: number; affect: PAD; baseline: PAD; appraisals: Appraisal; momentum: { monotonyStreak: number; strain: number } };
const clamp = (x:number, lo=-1, hi=1) => Math.max(lo,Math.min(hi,x));
const axes = ["pleasure","arousal","dominance"] as const;
export const HALF_LIFE_MS = 30 * 60 * 1000;
export function initialAffect(now:number):AffectState {
  if (!Number.isFinite(now)) throw new Error("Invalid world time");
  const baseline = {pleasure:0,arousal:-0.1,dominance:0.1};
  return {tick:0,updatedAt:now,affect:{...baseline},baseline,appraisals:{surprise:0,friction:0,agency:0.5,novelty:0.5},momentum:{monotonyStreak:0,strain:0}};
}
export function updateAffect(previous:AffectState, now:number, event?:Appraisal):AffectState {
  if (!Number.isFinite(now) || now < previous.updatedAt) throw new Error("Invalid world time");
  const decay = 2 ** (-(now-previous.updatedAt)/HALF_LIFE_MS);
  const affect = {...previous.affect};
  for (const axis of axes) affect[axis] = previous.baseline[axis]+(affect[axis]-previous.baseline[axis])*decay;
  const strain = previous.momentum.strain*decay;
  if (!event) return {...previous,updatedAt:now,affect,momentum:{...previous.momentum,strain}};
  for (const v of Object.values(event)) if (!Number.isFinite(v)||v<0||v>1) throw new Error("Invalid appraisal");
  const {surprise,friction,agency,novelty}=event;
  const monotonyStreak = novelty<0.15 ? Math.min(20,previous.momentum.monotonyStreak+1):0;
  const nextStrain = clamp(strain+0.15*friction*(1-agency)-0.1*agency*(1-friction),0,1);
  const delta:PAD = {
    pleasure:0.12*(agency-0.5)-0.07*friction-0.06*nextStrain-0.004*monotonyStreak,
    arousal:0.10*surprise+0.10*(novelty-0.5)+0.05*friction-0.004*monotonyStreak,
    dominance:0.13*(agency-0.5)-0.10*friction
  };
  for (const axis of axes) affect[axis]=clamp(affect[axis]+delta[axis]);
  return {...previous,tick:previous.tick+1,updatedAt:now,affect,appraisals:{...event},momentum:{monotonyStreak,strain:nextStrain}};
}

// Missing dimensions contribute no impulse, rather than pretending to be measured zero.
// Complete appraisals use the exact legacy equations.
export function updatePartialAffect(previous:AffectState,now:number,event?:{[K in keyof Appraisal]:number|null}):AffectState {
  if(!event||Object.values(event).every(v=>v===null))return updateAffect(previous,now);
  for(const v of Object.values(event))if(v!==null&&(!Number.isFinite(v)||v<0||v>1))throw Error("Invalid appraisal");
  if(Object.values(event).every(v=>v!==null))return updateAffect(previous,now,event as Appraisal);
  const decayed=updateAffect(previous,now);
  const {agency,novelty,friction,surprise}=event;
  const monotonyStreak=novelty===null?previous.momentum.monotonyStreak:novelty<0.15?Math.min(20,previous.momentum.monotonyStreak+1):0;
  const strain=agency!==null&&friction!==null?clamp(decayed.momentum.strain+0.15*friction*(1-agency)-0.1*agency*(1-friction),0,1):decayed.momentum.strain;
  const mono=novelty===null?0:0.004*monotonyStreak;
  const a=agency===null?0:agency-0.5;
  const f=friction??0;
  const delta:PAD={pleasure:0.12*a-0.07*f-(agency!==null&&friction!==null?0.06*strain:0)-mono,arousal:0.10*(surprise??0)+(novelty===null?0:0.10*(novelty-0.5))+0.05*f-mono,dominance:0.13*a-0.10*f};
  const affect={...decayed.affect};
  for(const axis of axes)affect[axis]=clamp(affect[axis]+delta[axis]);
  // Legacy appraisals field represents last observed values; raw nullable scores are retained in the replay audit.
  const appraisals={...previous.appraisals};
  for(const key of ["agency","novelty","friction","surprise"] as const)if(event[key]!==null)appraisals[key]=event[key]!;
  return {...decayed,tick:previous.tick+1,affect,appraisals,momentum:{monotonyStreak,strain}};
}

// E03D: goal progress and achievement are separate from immediate control.
// The legacy control arm remains unchanged. Unknown is not zero.
export type ExtendedAppraisal={ [K in keyof Appraisal]:number|null } & {progress:number|null;achievement:number|null};
export function updateExperientialAffect(previous:AffectState,now:number,event?:ExtendedAppraisal):AffectState{
 const decayed=updateAffect(previous,now);
 if(!event||Object.values(event).every(v=>v===null))return decayed;
 for(const [key,v] of Object.entries(event))if(v!==null&&(!Number.isFinite(v)||v<(key==="progress"?-1:0)||v>1))throw Error("Invalid appraisal");
 const {agency,novelty,friction,surprise,progress,achievement}=event;
 const productive=(progress!==null&&progress>=0.1)||(achievement!==null&&achievement>=0.1);
 const monotonyStreak=productive?0:novelty!==null&&progress!==null&&achievement!==null?(novelty<0.15&&progress<0.1&&achievement<0.1?Math.min(20,previous.momentum.monotonyStreak+1):0):previous.momentum.monotonyStreak;
 const mono=!productive&&novelty!==null&&novelty<0.15&&progress!==null&&achievement!==null?0.004*monotonyStreak:0;
 const strain=agency!==null&&friction!==null?clamp(decayed.momentum.strain+0.15*friction*(1-agency)-0.1*agency*(1-friction),0,1):decayed.momentum.strain;
 const a=agency===null?0:agency-0.5,f=friction??0,p=progress??0,h=achievement??0;
 // Control of an action can be high even when its consequence is unwelcome.
 // Positive agency or achievement must not turn a setback into a pleasure reward.
 const pleasureAgency=p<0?Math.min(0,a):a;
 const pleasureAchievement=p<0?0:h;
 const n=novelty===null?0:novelty-0.5;
 const delta:PAD={
  pleasure:0.06*pleasureAgency+0.06*p+0.12*pleasureAchievement-0.07*f-(agency!==null&&friction!==null?0.06*strain:0)-mono,
  arousal:0.10*(surprise??0)+0.10*(productive?Math.max(0,n):n)+0.03*p+0.04*h+0.05*f-mono,
  dominance:0.13*a+0.03*p+0.04*h-0.10*f
 };
 const affect={...decayed.affect};
 for(const axis of axes)affect[axis]=clamp(affect[axis]+delta[axis]);
 const appraisals={...previous.appraisals};
 for(const key of ["agency","novelty","friction","surprise"] as const)if(event[key]!==null)appraisals[key]=event[key]!;
 return {...decayed,tick:previous.tick+1,affect,appraisals,momentum:{monotonyStreak,strain}};
}
