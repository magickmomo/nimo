import {displayPoint,type Point} from "../../../shared/world-model/world-map";
import type {VerifiedOutcome} from "../memory";

type ExplorationChange = "already_there"|"first_visit"|"revisit";
export type PositionEffect = {
  kind:"position"; from:Point; to:Point; destination:ExplorationChange; target?:string;
};
export type ObservableEffect = PositionEffect
  | {kind:"inspection"; target:string; comparison:"first"|"changed"|"unchanged"}
  | {kind:"fullness"; before:number; after:number; boundaryLimited:boolean}
  | {kind:"inventory"; item:string; before:number; after:number};

// The visit lookup is one composite-primary-key read, only after confirmed movement.
export async function observedPosition(db:D1Database,from:Point,to:Point,target?:string):Promise<PositionEffect> {
  const same=from.x===to.x&&from.y===to.y;
  const visit=same?null:await db.prepare("SELECT visit_count FROM world_visited WHERE x=? AND y=?")
    .bind(to.x,to.y).first<{visit_count:number}>();
  if(!same&&!visit)throw Error("Missing observation for completed movement");
  return {kind:"position",from:displayPoint(from),to:displayPoint(to),
    destination:same?"already_there":visit!.visit_count===1?"first_visit":"revisit",...(target?{target}:{})};
}

export function effectFromExperience(experience:VerifiedOutcome|null):ObservableEffect|undefined {
  if(experience?.type==="inspection")return {kind:"inspection",target:experience.subject,comparison:experience.comparison};
  if(experience?.type==="eating"){
    const pct=(hunger:number)=>Math.round((100-hunger)*100)/100;
    return {kind:"fullness",before:pct(experience.before),after:pct(experience.after),boundaryLimited:experience.censored};
  }
  if(experience?.type==="picking")return {kind:"inventory",item:experience.fruit,before:experience.inventoryBefore,after:experience.inventoryAfter};
}

// A first-time destination or new/changed observation is not automatically a goal achievement.
export function explorationSignal(effect:ObservableEffect|undefined):"new"|"familiar"|undefined {
  if(effect?.kind==="position")return effect.destination==="first_visit"?"new":"familiar";
  if(effect?.kind==="inspection")return effect.comparison==="unchanged"?"familiar":"new";
}
