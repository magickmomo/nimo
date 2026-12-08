export type GardenSession={authenticated:boolean;passwordSession:boolean};
type GardenAccount={session:GardenSession|null;pending:number};

let inFlight:Promise<GardenAccount>|null=null;

/** The world and global header share startup work and reveal the same account state. */
export function readGardenAccount():Promise<GardenAccount>{
  if(inFlight)return inFlight;
  inFlight=(async()=>{
    try{
      const response=await fetch("/api/world/session",{cache:"no-store",signal:AbortSignal.timeout(8000)});
      const session=response.ok?await response.json() as GardenSession:null;
      if(!session?.authenticated)return {session,pending:0};
      let pending=0;
      try{
        const requests=await fetch("/api/world/requests",{cache:"no-store",signal:AbortSignal.timeout(4000)});
        if(requests.ok)pending=Math.max(0,Number((await requests.json()).pending)||0);
      }catch{/* The badge is optional. */}
      return {session,pending};
    }catch{return {session:null,pending:0};}
  })().finally(()=>{inFlight=null;});
  return inFlight;
}
