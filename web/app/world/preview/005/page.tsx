import WorldViewer from "./world-viewer";
import {isHostedWorld005} from "./preview-mode";
import {demoSnapshots,demoSteps} from "./scripted-demo";
import {notFound} from "next/navigation";

export const dynamic = "force-dynamic";
export const metadata = {title:"World 005 preview | Nimo’s Garden"};

export default function World005Page() {
  const hosted=isHostedWorld005();
  if(!hosted&&process.env.WORLD_005_LOCAL_VIEWER!=="1") notFound();
  return <main style={{maxWidth:960,margin:"30px auto",padding:"0 16px"}}>
    <h1>Nimo’s Garden · World 005</h1>
    <p>{hosted?"Scripted test replay. No live save, autonomous turns or AI calls.":"Local preview · Read-only window into the isolated garden"}</p>
    <WorldViewer demo={hosted?demoSnapshots().map((snapshot,i)=>({snapshot,label:demoSteps[i]})):undefined}/>
  </main>;
}
