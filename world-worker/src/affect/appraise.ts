import type {Appraisal} from "./engine";
import type {ObservableEffect} from "../turn/observable-effects";
export type ShadowObservation={action:string;failed:boolean;effect?:ObservableEffect;novelty:"none"|"progress"|"meaningful";pending:boolean;newPlace:boolean;oracleAnswered:boolean};
export function appraise(o:ShadowObservation):{scores:Appraisal; evidence:string[]}|null {
  const evidence:string[]=[];
  // Unknown is not failure. Infrastructure errors are not garden friction.
  if(o.failed)return null;
  const e=o.effect;
  let agency=0.5, novelty=0.5, surprise=0, friction=0;
  if(e?.kind==="inspection"){
    agency=0.6;novelty=e.comparison==="unchanged"?0.05:e.comparison==="first"?0.9:0.75;
    evidence.push("inspection:"+e.comparison);
  }else if(e?.kind==="position"){
    agency=e.destination==="already_there"?0.5:0.7;
    novelty=e.destination==="first_visit"?0.9:0.15;
    evidence.push("position:"+e.destination);
  }else if(e?.kind==="fullness"||e?.kind==="inventory"){
    agency=e.after!==e.before?0.8:0.5;novelty=0.25;
    evidence.push(e.kind+":observed_change");
  }
  if(!o.pending&&o.novelty!=="none"){
    novelty=Math.max(novelty,o.novelty==="meaningful"?0.85:0.6);
    agency=Math.max(agency,0.7);evidence.push("verified_novelty:"+o.novelty);
  }
  if(o.newPlace||o.oracleAnswered){
    novelty=Math.max(novelty,0.85);agency=Math.max(agency,0.65);
    evidence.push(...(o.newPlace?["new_place"]:[]),...(o.oracleAnswered?["oracle_answered"]:[]));
  }
  // Surprise and experienced friction are unmeasured in this version.
  // No invented expectations or inferred frustration from API latency.
  return evidence.length?{scores:{agency,novelty,surprise,friction},evidence}:null;
}
