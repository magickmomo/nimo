import {observe,snapshot} from "./observation";
import {loadGardenSave} from "./layout-save";
import type {Save} from "./state";
import {parseCommand,runTurn} from "./turn";

import {brainEnv,brainTurn,brainStatus,consolidatePersonalExperiences,syncExperiences,type BrainEnv} from "./brain-turn";

type Env = BrainEnv & {GARDEN_PREVIEW:DurableObjectNamespace; W005_LOCAL_TOKEN?:string; W005_HOSTED?:string};
const saveKey="world-005-preview:v1";
const headers={"Cache-Control":"no-store"};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers});
const routes=["/snapshot","/observe","/audit","/turn","/brain-turn","/consolidate"];

export default {
  fetch(request:Request,env:Env) {
    const url=new URL(request.url);
    if((env.W005_HOSTED!=="1"&&!["127.0.0.1","localhost"].includes(url.hostname))||!routes.includes(url.pathname))
      return json({error:"Not found"},404);
    if((["/turn","/brain-turn","/consolidate"].includes(url.pathname)?"POST":"GET")!==request.method)
      return json({error:"Method not allowed"},405);
    if(url.pathname!=="/snapshot"&&(!env.W005_LOCAL_TOKEN||request.headers.get("Authorization")!==`Bearer ${env.W005_LOCAL_TOKEN}`))
      return json({error:"Not found"},404);
    return env.GARDEN_PREVIEW.get(env.GARDEN_PREVIEW.idFromName(saveKey)).fetch(request);
  },
};

export class World005Preview {
  private busy=false;
  constructor(private readonly state:DurableObjectState,private readonly env:Env) {}
  async fetch(request:Request) {
    const url=new URL(request.url);
    const path=url.pathname;
    const now=Date.now();
    const storage=this.state.storage;
    if(path==="/snapshot"||path==="/observe"||path==="/audit"){
      const saved=loadGardenSave(await storage.get<Save>(saveKey));
      if(path==="/snapshot") return json(snapshot(saved,now));
      if(path==="/observe") return json(observe(saved,now));
      const id=url.searchParams.get("id");
      if(id && /^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
        const audit=await storage.get(`brain-audit:${id}`);
        return json({audit:audit??null,trace:saved.turns.find(turn=>turn.id===id)??null});
      }
      const cognitiveEntries=Object.fromEntries(Object.entries(saved.cognitive).map(([name,value])=>[name,Array.isArray(value)?value.length:Number(value!=null)]));
      const configured=brainEnv(this.env??{});
      return json({world:saved.world,version:saved.version,cognitiveEntries,turns:saved.turns,
        brain:configured?await brainStatus(configured):null});
    }
    if(this.busy) return json({error:"Another World 005 operation is running"},409);
    this.busy=true;
    try {
      const saved=loadGardenSave(await storage.get<Save>(saveKey));
      const configured=brainEnv(this.env??{});
      if(path==="/brain-turn"||path==="/consolidate"){
        if(!configured) return json({error:"World 005 cognition is not configured"},503);
        if(path==="/consolidate"){
          await syncExperiences(storage,configured.DB,saved);
          const review=await consolidatePersonalExperiences(configured);
          return json({review:review??null});
        }
        const input=await request.json() as {id?:unknown};
        if(typeof input?.id!=="string"||! /^[a-zA-Z0-9_-]{1,64}$/.test(input.id)) throw Error("Invalid turn ID");
        const result=await brainTurn(storage,saveKey,saved,configured,input.id);
        return json(result,result.trace.applied?200:422);
      }
      const command=parseCommand(await request.json());
      // Pick the random draw once, not once per transaction attempt.
      const roll=Math.random();
      return await this.state.storage.transaction(async storage=>{
        const saved=loadGardenSave(await storage.get<Save>(saveKey));
        const {state,trace,replayed}=runTurn(saved,command,now,()=>roll);
        if(!replayed) await storage.put(saveKey,state);
        return json({trace,replayed,version:state.version},trace.applied?200:422);
      });
    } catch(e) {
      return json({error:e instanceof Error?e.message:"Invalid turn"},409);
    } finally {
      this.busy=false;
    }
  }
}
