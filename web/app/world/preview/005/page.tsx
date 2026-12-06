import WorldViewer from "./world-viewer";
import {notFound} from "next/navigation";

import {isHostedWorld005} from "./preview-mode";

export const dynamic = "force-dynamic";
export const metadata = {title:"World 005 preview | Nimo’s Garden"};

export default function World005Page() {
  if(!isHostedWorld005()&&process.env.WORLD_005_LOCAL_VIEWER!=="1") notFound();
  return <main style={{maxWidth:960,margin:"30px auto",padding:"0 16px"}}>
    <h1>Nimo’s Garden · World 005</h1>
    <p>Live view of the test garden</p>
    <WorldViewer/>
  </main>;
}
