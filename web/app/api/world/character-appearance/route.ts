import {NextResponse} from "next/server";
import {DEFAULT_APPEARANCE,parseAppearance} from "../../../../../shared/world-model/character-appearance";
import {isCharacterPreview} from "../../../../lib/character-preview-server";
export const dynamic="force-dynamic";
export async function GET(){
  const preview=isCharacterPreview(),headers={"Cache-Control":"no-store"};
  if(!preview&&process.env.WORLD_WORKER_URL&&process.env.WORLD_INTERNAL_SECRET){
    try{
      const res=await fetch(process.env.WORLD_WORKER_URL.replace(/\/$/,"")+"/character-appearance",{headers:{Authorization:"Bearer "+process.env.WORLD_INTERNAL_SECRET},cache:"no-store",signal:AbortSignal.timeout(5000)});
      if(res.ok){const appearance=parseAppearance((await res.json()).appearance);if(appearance)return NextResponse.json({appearance,preview},{headers});}
    }catch{/* legacy Worker or temporarily unavailable: retain model fallback */}
    return NextResponse.json({error:"Appearance service unavailable"},{status:503,headers});
  }
  return NextResponse.json({appearance:DEFAULT_APPEARANCE,preview},{headers});
}
