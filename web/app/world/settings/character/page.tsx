import {cookies} from "next/headers";
import {redirect} from "next/navigation";
import {hasOwnerSession} from "../../../../lib/world-owner-session";
import {isCharacterPreview} from "../../../../lib/character-preview-server";
import CharacterStudio from "./character-studio";
import "./studio.css";
export const dynamic="force-dynamic";
export default async function CharacterStudioPage(){
  if(!await hasOwnerSession({cookies:await cookies()}))redirect("/login");
  return <CharacterStudio preview={isCharacterPreview()}/>;
}
