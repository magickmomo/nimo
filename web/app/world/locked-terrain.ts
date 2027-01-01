// The surrounding landscape is presentation only. It contains no tiles,
// hit targets or world objects. Its repeat follows the shared map camera.
const WIDTH=232, HEIGHT=128;
export const LOCKED_GRASS_COLOR="#838d7c";
function texture(){
  // A repeatable, tile-free grey-green meadow painted with small grass blades.
  const marks:string[]=[];
  let seed=62317;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<460;i++){
    const x=random()*WIDTH,y=random()*HEIGHT;
    const h=2+random()*4,w=1+random()*2;
    const fill=["#6d7969","#798574","#929d88","#a0a996"][Math.floor(random()*4)];
    // Wrap marks crossing the texture's edges so the repeat has no seams.
    for(const dx of [-WIDTH,0,WIDTH])for(const dy of [-HEIGHT,0,HEIGHT]){
      const px=x+dx,py=y+dy;
      if(px+w<0||px-w>WIDTH||py<0||py-h>HEIGHT)continue;
      marks.push(`<path d="M${(px-w).toFixed(1)} ${py.toFixed(1)}q${w.toFixed(1)} ${(-h*.6).toFixed(1)} ${w.toFixed(1)} ${(-h).toFixed(1)}q.2 ${(h*.7).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}Z" fill="${fill}" opacity=".6"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><rect width="100%" height="100%" fill="${LOCKED_GRASS_COLOR}"/>${marks.join("")}</svg>`;
}
const backgroundImage=`url("data:image/svg+xml,${encodeURIComponent(texture())}")`;
export function lockedTerrainStyle(viewX:number,viewY:number,scale:number,threeReady=false){
  return {
    backgroundColor:LOCKED_GRASS_COLOR,
    backgroundImage:threeReady?"none":backgroundImage,
    backgroundSize:`${WIDTH*scale}px ${HEIGHT*scale}px`,
    backgroundPosition:`${-viewX*scale}px ${-viewY*scale}px`,
    backgroundRepeat:"repeat",
  };
}
