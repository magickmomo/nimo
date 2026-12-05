import {observe,snapshot} from "./observation";
import {blankSave,type Save} from "./state";
import {parseCommand,runTurn} from "./turn";

type Env = {GARDEN_PREVIEW:DurableObjectNamespace; W005_LOCAL_TOKEN?:string};
const saveKey="world-005-preview:v1";
const headers={"Cache-Control":"no-store"};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers});
const routes=["/snapshot","/observe","/audit","/turn"];

export default {
  fetch(request:Request,env:Env) {
    const url=new URL(request.url);
    if(!["127.0.0.1","localhost"].includes(url.hostname)||!routes.includes(url.pathname))
      return json({error:"Not found"},404);
    if(url.pathname==="/turn"?request.method!=="POST":request.method!=="GET")
      return json({error:"Method not allowed"},405);
    if(url.pathname!=="/snapshot"&&(!env.W005_LOCAL_TOKEN||request.headers.get("Authorization")!==`Bearer ${env.W005_LOCAL_TOKEN}`))
      return json({error:"Not found"},404);
    return env.GARDEN_PREVIEW.get(env.GARDEN_PREVIEW.idFromName(saveKey)).fetch(request);
  },
};

export class World005Preview {
  constructor(private readonly state:DurableObjectState) {}
  async fetch(request:Request) {
    const path=new URL(request.url).pathname;
    const now=Date.now();
    if(path!=="/turn"){
      const saved=await this.state.storage.get<Save>(saveKey)??blankSave();
      if(path==="/snapshot") return json(snapshot(saved,now));
      if(path==="/observe") return json(observe(saved,now));
      const emptyStores=Object.fromEntries(Object.entries(saved.cognitive).map(([name,value])=>[name,Array.isArray(value)?value.length:Number(value!==null)]));
      return json({world:saved.world,version:saved.version,cognitiveEntries:emptyStores,turns:saved.turns});
    }
    try {
      const command=parseCommand(await request.json());
      // Pick the random draw once, not once per transaction attempt.
      const roll=Math.random();
      return await this.state.storage.transaction(async storage=>{
        const saved=await storage.get<Save>(saveKey)??blankSave();
        const {state,trace,replayed}=runTurn(saved,command,now,()=>roll);
        if(!replayed) await storage.put(saveKey,state);
        return json({trace,replayed,version:state.version},trace.applied?200:422);
      });
    } catch(e) {
      return json({error:e instanceof Error?e.message:"Invalid turn"},409);
    }
  }
}
