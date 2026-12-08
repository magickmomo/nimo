import {WORLD_SIZE} from "../../lib/world-map";
import type {MapProjection} from "./three-world-projection";

export const MEADOW_TEXTURE_BLEED=108;
const center=(WORLD_SIZE-1)/2;

/** Signed distance to a rounded, slightly uneven meadow, in world tiles. */
export function meadowEdgeDistance(x:number,z:number){
  const radius=1.85;
  const half=WORLD_SIZE/2+.74;
  const dx=Math.abs(x-center)-half+radius;
  const dz=Math.abs(z-center)-half+radius;
  const rounded=Math.hypot(Math.max(dx,0),Math.max(dz,0))+Math.min(Math.max(dx,dz),0)-radius;
  return rounded+.22*Math.sin(x*1.23+z*.78)+.15*Math.cos(x*.71-z*1.46);
}

export function meadowEdgeCoverage(x:number,z:number){
  const t=Math.max(0,Math.min(1,(.16-meadowEdgeDistance(x,z))/1.22));
  return t*t*(3-2*t);
}

function meadowOutline(map:MapProjection,edge:number){
  const points=Array.from({length:160},(_,index)=>{
    const angle=index/160*2*Math.PI,ux=Math.cos(angle),uz=Math.sin(angle);
    let lo=0,hi:number=WORLD_SIZE;
    for(let i=0;i<14;i++){
      const r=(lo+hi)/2;
      if(meadowEdgeDistance(center+r*ux,center+r*uz)<edge)lo=r;else hi=r;
    }
    const x=center+lo*ux,z=center+lo*uz;
    return [(map.originX+(x-z)*map.halfTileWidth).toFixed(2),(map.originY+(x+z)*map.halfTileHeight).toFixed(2)].join(",");
  });
  return points.join(" ");
}

/** Painterly underlay only: nothing here becomes a playable tile or hit target. */
export function meadowBackdrop(map:MapProjection){
  return `<defs>
    <linearGradient id="three-meadow-floor" x1="8%" y1="18%" x2="88%" y2="88%">
      <stop stop-color="#719a53"/><stop offset=".48" stop-color="#89ad60"/><stop offset="1" stop-color="#658e51"/>
    </linearGradient>
    <filter id="three-meadow-haze" x="-20%" y="-30%" width="140%" height="160%">
      <feGaussianBlur stdDeviation="13"/>
    </filter>
    <filter id="three-meadow-feather" x="-20%" y="-30%" width="140%" height="160%">
      <feGaussianBlur stdDeviation="7"/>
    </filter>
  </defs>
  <polygon points="${meadowOutline(map,.88)}" fill="#4d7351" opacity=".36" filter="url(#three-meadow-haze)"/>
  <polygon points="${meadowOutline(map,.10)}" fill="url(#three-meadow-floor)" filter="url(#three-meadow-feather)"/>`;
}
