// Cosmetic data only. Never part of the simulation state or decision context.
export const CHARACTER_BASE="pebble-v5" as const;
export const CHARACTER_SLIDERS={
  width:[.82,1.16,1],height:[.86,1.15,1],depth:[.88,1.14,1],
  crownTaper:[-.12,.24,0],rearCurvature:[-.08,.12,0],
  visorWidth:[.86,1.13,1],visorHeight:[.86,1.13,1],visorDepth:[.85,1.15,1],
  eyeSize:[.85,1.15,1],eyeSpacing:[.85,1.15,1],eyeHeight:[-.025,.025,0],
  legLength:[.88,1.12,1],legThickness:[.85,1.15,1],legSpacing:[.9,1.10,1],
  roughness:[.6,1,.88],
} as const;
export const CHARACTER_COLORS={shell:"#f8e7c9",rim:"#543450",visor:"#281b2c",eyes:"#ffdc7f",legs:"#644d70",hindLegs:"#4f3c59"} as const;
export type NumericKey=keyof typeof CHARACTER_SLIDERS;
export type ColorKey=keyof typeof CHARACTER_COLORS;
export type CharacterAppearance={base:typeof CHARACTER_BASE}&Record<NumericKey,number>&Record<ColorKey,string>;
export const DEFAULT_APPEARANCE=Object.freeze({
  base:CHARACTER_BASE,...Object.fromEntries(Object.entries(CHARACTER_SLIDERS).map(([key,range])=>[key,range[2]])),...CHARACTER_COLORS
}) as Readonly<CharacterAppearance>;
export type CharacterVersion={id:string;name:string;createdAt:string;appearance:CharacterAppearance};
export type CharacterHistory={activeId:string|null;versions:CharacterVersion[]};
export function parseAppearance(value:unknown):CharacterAppearance|null{
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const obj=value as Record<string,unknown>;
  if(obj.base!==CHARACTER_BASE||Object.keys(obj).length!==Object.keys(DEFAULT_APPEARANCE).length)return null;
  for(const [key,[min,max]] of Object.entries(CHARACTER_SLIDERS)){
    if(typeof obj[key]!=="number"||!Number.isFinite(obj[key])||Number(obj[key])<min-1e-10||Number(obj[key])>max+1e-10)return null;
  }
  for(const key of Object.keys(CHARACTER_COLORS))if(typeof obj[key]!=="string"||!/^#[0-9a-f]{6}$/i.test(String(obj[key])))return null;
  return Object.fromEntries(Object.keys(DEFAULT_APPEARANCE).map(k=>[k,obj[k]])) as CharacterAppearance;
}
export function parseVersionName(name:unknown){return typeof name==="string"&&name.trim().length>0&&name.trim().length<=60?name.trim():null;}
export const CHARACTER_HISTORY_LIMIT=100;
export function currentAppearance(history:CharacterHistory):CharacterAppearance{
  return history.versions.find(v=>v.id===history.activeId)?.appearance??{...DEFAULT_APPEARANCE};
}
