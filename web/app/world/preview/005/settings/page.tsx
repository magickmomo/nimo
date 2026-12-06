import "../preview.css";
import {notFound} from "next/navigation";
import {isHostedWorld005} from "../preview-mode";
import RendererSettings from "./renderer-settings";

export const dynamic="force-dynamic";
export const metadata={title:"Settings | Nimo’s Garden"};
export default function SettingsPage(){
  if(!isHostedWorld005()&&process.env.WORLD_005_LOCAL_VIEWER!=="1")notFound();
  return <RendererSettings/>;
}
