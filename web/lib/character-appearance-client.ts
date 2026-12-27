import {CHARACTER_HISTORY_LIMIT,DEFAULT_APPEARANCE,currentAppearance,parseAppearance,parseVersionName,type CharacterAppearance,type CharacterHistory} from "../../shared/world-model/character-appearance";
const KEY="nimo.character-studio.preview.v1";
export function readPreviewHistory():CharacterHistory{
  try{
    const value=JSON.parse(localStorage.getItem(KEY)??"null");
    if(!value||!Array.isArray(value.versions))return {activeId:null,versions:[]};
    const versions:CharacterHistory["versions"]=value.versions.slice(0,CHARACTER_HISTORY_LIMIT).flatMap((v:unknown)=>{
      if(!v||typeof v!=="object")return [];
      const row=v as Record<string,unknown>,appearance=parseAppearance(row.appearance),name=parseVersionName(row.name);
      return appearance&&name&&typeof row.id==="string"&&typeof row.createdAt==="string"?[{id:row.id,name,createdAt:row.createdAt,appearance}]:[];
    });
    return {activeId:versions.some(v=>v.id===value.activeId)?value.activeId:null,versions};
  }catch{return {activeId:null,versions:[]};}
}
export type CharacterMutation={action:"save";name:string;appearance:CharacterAppearance;apply:boolean}|{action:"apply";id:string|null};
export async function characterHistory(preview:boolean):Promise<CharacterHistory>{
  if(preview)return readPreviewHistory();
  const res=await fetch("/api/world/character-appearance/owner",{cache:"no-store"});
  if(!res.ok)throw Error("Could not load character versions");
  return res.json();
}
export async function mutateCharacter(preview:boolean,mutation:CharacterMutation):Promise<CharacterHistory>{
  if(preview){
    const history=readPreviewHistory();
    if(mutation.action==="save"){
      const name=parseVersionName(mutation.name),appearance=parseAppearance(mutation.appearance);
      if(!name||!appearance)throw Error("Invalid character version");
      if(history.versions.length>=CHARACTER_HISTORY_LIMIT)throw Error("Version history is full");
      const id=crypto.randomUUID();
      history.versions.unshift({id,name,createdAt:new Date().toISOString(),appearance});
      if(mutation.apply)history.activeId=id;
    }else{
      if(mutation.id!==null&&!history.versions.some(v=>v.id===mutation.id))throw Error("Version not found");
      history.activeId=mutation.id;
    }
    localStorage.setItem(KEY,JSON.stringify(history));
    window.dispatchEvent(new Event("nimo:appearance"));
    return history;
  }
  const res=await fetch("/api/world/character-appearance/owner",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(mutation),cache:"no-store"});
  const result=await res.json();
  if(!res.ok)throw Error(result.error??"Could not save character");
  window.dispatchEvent(new Event("nimo:appearance"));
  return result;
}
export async function fetchActiveAppearance(signal?:AbortSignal):Promise<CharacterAppearance>{
  const res=await fetch("/api/world/character-appearance",{cache:"no-store",signal});
  if(!res.ok)throw Error("Appearance unavailable");
  const {appearance,preview}=await res.json();
  if(preview===true)return currentAppearance(readPreviewHistory());
  return parseAppearance(appearance)??{...DEFAULT_APPEARANCE};
}
