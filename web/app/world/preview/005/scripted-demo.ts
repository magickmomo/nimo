// A deterministic, illustrative replay generated with the actual world rules.
// No caller input, storage, network or model access.
import {blankSave,cropMs} from "../../../../../world-worker/src/world-005/state";
import {runTurn,type Choice} from "../../../../../world-worker/src/world-005/turn";
import {snapshot} from "../../../../../world-worker/src/world-005/observation";

export const demoSteps=["Starting garden","Sapling planted","Turnip growing","Land unlocked"];
export function demoSnapshots() {
  const start=Date.UTC(2026,11,6,12);
  let state=blankSave();
  const frames=[snapshot(state,start)];
  function turn(choice:Choice,now=start) {
    const id=`demo-${state.version+1}`;
    const result=runTurn(state,{id,choice,observationVersion:state.version},now,()=>0.5);
    if(!result.trace.applied) throw new Error(`Invalid demo turn: ${result.trace.outcome}`);
    state=result.state;
  }
  turn({name:"walk",target:{x:2,y:1}});
  turn({name:"sapling",target:{x:2,y:2}});
  frames.push(snapshot(state,start));
  turn({name:"walk",target:{x:1,y:1}});
  turn({name:"plant",target:{x:1,y:2}});
  turn({name:"water",target:{x:1,y:2}});
  frames.push(snapshot(state,start+cropMs/2));
  const harvest=start+cropMs;
  turn({name:"harvest",target:{x:1,y:2}},harvest);
  turn({name:"sell",item:"turnip"},harvest);
  turn({name:"walk",target:{x:5,y:2}},harvest);
  turn({name:"unlock",target:{x:6,y:2}},harvest);
  turn({name:"walk",target:{x:6,y:2}},harvest);
  frames.push(snapshot(state,harvest));
  return frames;
}
