// The surrounding landscape is presentation only. It contains no tiles,
// hit targets or world objects. Its repeat follows the shared map camera.
const WIDTH=232, HEIGHT=128;
export const LOCKED_TERRAIN_PALETTES={
  sage:{label:"Sage",ground:"#839e74",bottom:"#66835b",top:"#a4ba8b",backlight:"#b6c99c"},
  meadow:{label:"Meadow",ground:"#8fa56b",bottom:"#789455",top:"#b1c386",backlight:"#c0d198"},
  fern:{label:"Fern",ground:"#73936d",bottom:"#5b7b56",top:"#98b48e",backlight:"#abca9e"},
  cool:{label:"Cool green",ground:"#789b88",bottom:"#5f8574",top:"#a0bfa8",backlight:"#b3ccb6"},
  grey:{label:"Grey",ground:"#838d7c",bottom:"#737e6c",top:"#a0aa96",backlight:"#b0b7a4"},
  night:{label:"Night blue",ground:"#263856",bottom:"#243d64",top:"#536e9d",backlight:"#819dd0"},
  starry:{label:"Starry blue",ground:"#304d84",bottom:"#294477",top:"#6086c5",backlight:"#8eb0e0"},
  slate:{label:"Slate blue",ground:"#526c86",bottom:"#405b79",top:"#8299b6",backlight:"#a5b7cd"},
  cornflower:{label:"Cornflower",ground:"#697fa8",bottom:"#526b9b",top:"#96adde",backlight:"#b0c3ed"},
  ocean:{label:"Petrol blue",ground:"#3d6579",bottom:"#305566",top:"#699bab",backlight:"#9dbbc4"},
  indigo:{label:"Indigo",ground:"#4e4e79",bottom:"#414571",top:"#7e82b2",backlight:"#a0a1cf"},
  lavender:{label:"Lavender",ground:"#76688e",bottom:"#63577f",top:"#aa98bf",backlight:"#c5b5d1"},
} as const;
export type LockedTerrainPaletteId=keyof typeof LOCKED_TERRAIN_PALETTES;
export const DEFAULT_LOCKED_PALETTE:LockedTerrainPaletteId="night";
export const LOCKED_GRASS_COLOR=LOCKED_TERRAIN_PALETTES[DEFAULT_LOCKED_PALETTE].ground;
export function lockedTerrainPalette(id:unknown):LockedTerrainPaletteId{
  return typeof id==="string"&&Object.hasOwn(LOCKED_TERRAIN_PALETTES,id)?id as LockedTerrainPaletteId:DEFAULT_LOCKED_PALETTE;
}
function texture(id:LockedTerrainPaletteId){
  const palette=LOCKED_TERRAIN_PALETTES[id];
  // Same pattern and camera projection for all palettes, including SVG mode.
  const marks:string[]=[];
  let seed=62317;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<460;i++){
    const x=random()*WIDTH,y=random()*HEIGHT;
    const h=2+random()*4,w=1+random()*2;
    const fill=[palette.bottom,palette.ground,palette.top,palette.backlight][Math.floor(random()*4)];
    for(const dx of [-WIDTH,0,WIDTH])for(const dy of [-HEIGHT,0,HEIGHT]){
      const px=x+dx,py=y+dy;
      if(px+w<0||px-w>WIDTH||py<0||py-h>HEIGHT)continue;
      marks.push(`<path d="M${(px-w).toFixed(1)} ${py.toFixed(1)}q${w.toFixed(1)} ${(-h*.6).toFixed(1)} ${w.toFixed(1)} ${(-h).toFixed(1)}q.2 ${(h*.7).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}Z" fill="${fill}" opacity=".6"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><rect width="100%" height="100%" fill="${palette.ground}"/>${marks.join("")}</svg>`;
}
const textures=new Map<LockedTerrainPaletteId,string>();
export function lockedTerrainStyle(viewX:number,viewY:number,scale:number,threeReady=false,id:LockedTerrainPaletteId=DEFAULT_LOCKED_PALETTE){
  let backgroundImage="none";
  if(!threeReady){
    backgroundImage=textures.get(id)??`url("data:image/svg+xml,${encodeURIComponent(texture(id))}")`;
    textures.set(id,backgroundImage);
  }
  return {
    backgroundColor:LOCKED_TERRAIN_PALETTES[id].ground,
    backgroundImage,
    backgroundSize:`${WIDTH*scale}px ${HEIGHT*scale}px`,
    backgroundPosition:`${-viewX*scale}px ${-viewY*scale}px`,
    backgroundRepeat:"repeat",
  };
}
