export const REST_WINDOW_MS=10*60_000;
export const NOOK_RECOVERY_MULTIPLIER=1.5;
export const WELL_RESTED_MESSAGE="You are well rested. Perhaps you can do something else.";
// Align with the whole percentage Nimo sees. The recovery curve otherwise
// approaches full energy without ever quite reaching it.
export const energyPercent=(energy:number)=>Math.round(energy*100);
export const isWellRested=(energy:number)=>energyPercent(energy)>=100;
export type RestPause={startedAt:string;until:string;atNook:boolean};
export type RestRecap={minutes:number;recoveredPoints:number;atNook:boolean;endedBy:"elapsed"|"visitor"|"hunger"};

export function startRest(now:Date,atNook:boolean):RestPause {
  return {startedAt:now.toISOString(),until:new Date(now.getTime()+REST_WINDOW_MS).toISOString(),atNook};
}

export const restEnabled=(env:{TIMED_REST?:string;REST_ACTION_ENABLED?:string})=>env.REST_ACTION_ENABLED!=="false"&&env.TIMED_REST==="true";
export const energyEnabled=(env:{TIMED_REST?:string;WORK_ENERGY?:string;REST_ACTION_ENABLED?:string})=>restEnabled(env)&&env.WORK_ENERGY==="true";
export const hasRestTime=(pause:RestPause,now:Date)=>now.getTime()<Date.parse(pause.until);

export function finishRest(pause:RestPause,now:Date,energy:number,restore:boolean,visitor:boolean,hungry:boolean) {
  const elapsed=hasRestTime(pause,now);
  const endedBy:RestRecap["endedBy"]=!elapsed?"elapsed":visitor?"visitor":hungry?"hunger":"elapsed";
  const minutes=Math.max(0,Math.min(REST_WINDOW_MS,now.getTime()-Date.parse(pause.startedAt),
    Date.parse(pause.until)-Date.parse(pause.startedAt)))/60_000;
  // Exponential recovery compounds consistently: two short pauses are equivalent
  // to one equal-length pause. The nook runs the same curve 1.5 times faster.
  const multiplier=pause.atNook?NOOK_RECOVERY_MULTIPLIER:1;
  const recovered=restore?(1-energy)*(-Math.expm1(-0.12*multiplier*(minutes||0))):0;
  const after=energy+recovered;
  const settled=recovered>0&&isWellRested(after)?1:Math.min(1,after);
  return {energy:settled,recap:{minutes:Math.round((minutes||0)*10)/10,
    recoveredPoints:Math.round((settled-energy)*1000)/10,atNook:pause.atNook,endedBy} satisfies RestRecap};
}

export function workCost({action,event,failed,walkedSteps=0,drawMarks=0}:{
  action:string;event?:string;failed:boolean;walkedSteps?:number;drawMarks?:number;
}):number {
  if(failed)return 0;
  if(action==="travel_to"||action==="travel_to_object")return Math.min(walkedSteps,32)*0.0025;
  if(action==="THINK")return 0.003;
  if(event==="SKETCH_DRAWN")return 0.012+Math.min(drawMarks,20)*0.003;
  if(event==="TERMINAL_DRAFT_SAVED")return 0.075;
  if(event==="HARVEST_CROP_OK")return 0.045;
  if(event==="SKETCH_STARTED"||event==="GALLERY_ARTWORK_HUNG")return 0.012;
  if(event==="PICK_OK"||event==="FLOWERS_PICKED"||event==="PLANT_SEED_OK"||event==="WATER_PLOT_OK")return 0.0125;
  return 0;
}
