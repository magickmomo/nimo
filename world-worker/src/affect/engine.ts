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
