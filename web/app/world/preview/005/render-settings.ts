export type RenderSettings={pixelSize:number;antialias:boolean;flatShading:boolean;hardShadows:boolean};
export const originalRenderSettings:RenderSettings={pixelSize:1,antialias:true,flatShading:false,hardShadows:false};
export const defaultRenderSettings:RenderSettings={pixelSize:2,antialias:false,flatShading:false,hardShadows:false};
const storageKey="nimo.world005.renderSettings";
export function loadRenderSettings():RenderSettings{
  try{
    const saved=JSON.parse(window.localStorage.getItem(storageKey)??"null");
    if(saved&&[1,2,3,4,5].includes(saved.pixelSize)&&typeof saved.antialias==="boolean"&&typeof saved.flatShading==="boolean"&&typeof saved.hardShadows==="boolean")return {pixelSize:saved.pixelSize,antialias:saved.antialias,flatShading:saved.flatShading,hardShadows:saved.hardShadows};
  }catch{/* Storage may be unavailable. */}
  return {...defaultRenderSettings};
}
export function saveRenderSettings(settings:RenderSettings):boolean{
  try{window.localStorage.setItem(storageKey,JSON.stringify(settings));return true;}catch{return false;}
}
