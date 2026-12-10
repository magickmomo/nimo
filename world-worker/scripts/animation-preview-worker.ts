// Sandbox-only test Worker. Uses the garden's actual routing and Rest
// validation, but has no D1, cron, credentials, or autonomous model calls.
import {shortestPath} from "../../shared/world-model/world-map";
import {restAtGardenNook} from "../src/turn/bench-rest";

export default {
  async fetch(request:Request) {
    const url=new URL(request.url);
    if(request.method!=="GET"||url.pathname!=="/snapshot")return new Response("Not found",{status:404});
    const pose=url.searchParams.get("pose")??"idle";
    if(!["idle","walk","think","rest","sleep"].includes(pose))return new Response("Unknown pose",{status:400});
    const now=Date.now(),iso=(delta=0)=>new Date(now+delta).toISOString();
    const front={x:6,y:11},start={x:4,y:11};
    const walk=pose==="walk",rest=pose==="rest",thinking=pose==="think";
    const path=walk?shortestPath(start,front):null;
    if(walk&&!path)return new Response("No path",{status:500});
    const events=thinking?[{id:1,kind:"thought",action:"THINK",content:"Preview thought.",created_at:iso()}]
     :rest?[{id:1,kind:"tool",action:"RESTED",content:restAtGardenNook(front),created_at:iso()}]:[];
    return Response.json({
      world:{state:{emotions:{hunger:.27,curiosity:.91},lastTick:iso(-1000),lastRestedAt:rest?iso():null},next_tick:iso(90000)},
      position:walk?start:front,events,autonomousEnabled:true,scheduledAsleep:pose==="sleep",
      journey:path?{status:"travelling",path,stepIndex:0,stepMs:950,startedAt:iso(500),pausedAt:null}:undefined,
      vending:{coins:12,inspected:false,items:[]},
    },{headers:{"Cache-Control":"no-store","X-Nimo-Preview":"bench-animation"}});
  },
};
