import {initialAffect,updateAffect,updateExperientialAffect} from "./engine.ts";
import {appraise,type ShadowObservation} from "./appraise.ts";
import {dynamicAppraise,type AppraisalProvider,type Experience} from "./dynamic-appraisal.ts";
export type ReplayEvent=Experience & {baseline:ShadowObservation};
export async function replayAffect(events:ReplayEvent[],provider:AppraisalProvider){
 if(!events.length)return [];
 let control=initialAffect(events[0].at),dynamic=initialAffect(events[0].at);
 const rows=[];
 const history:Experience[]=[];
 for(const {baseline,...current} of events){
  const old=appraise(baseline);
  control=updateAffect(control,current.at,old?.scores);
  let appraisal: Awaited<ReturnType<typeof dynamicAppraise>>=null;
  let rejection:string|undefined;
  try { appraisal=await dynamicAppraise({current,history},provider); }
  catch(error){const message=error instanceof Error?error.message:String(error);if(!/^(Invalid appraisal|Invalid score:|Invalid evidence:|Invalid explanation:|Surprise requires prior expectation)/.test(message))throw error;rejection=message;}
  const scores=appraisal?.scores;
  dynamic=updateExperientialAffect(dynamic,current.at,scores);
  rows.push({id:current.id,at:current.at,action:current.action,model:provider.model,control:control.affect,dynamic:dynamic.affect,baseline:old,appraisal,rejection,applied:!!scores&&Object.values(scores).some(v=>v!==null)});
  history.push(current);
 }
 return rows;
}
