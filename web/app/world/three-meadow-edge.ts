import {WORLD_SIZE} from "../../lib/world-map";
import type {MapProjection} from "./three-world-projection";

// Rasterize only the playable garden; the repeating locked terrain fills the
// full viewport beneath it, independent of how far the camera is zoomed out.
export const MEADOW_TEXTURE_BLEED=108;
const center=(WORLD_SIZE-1)/2;

/** Signed distance to the authoritative square tile footprint, in world tiles. */
export function meadowEdgeDistance(x:number,z:number){
  const dx=Math.abs(x-center)-WORLD_SIZE/2;
  const dz=Math.abs(z-center)-WORLD_SIZE/2;
  return Math.hypot(Math.max(dx,0),Math.max(dz,0))+Math.min(Math.max(dx,dz),0);
}

export function meadowEdgeCoverage(x:number,z:number){
  // Taper grass density just inside the boundary, never grow bright blades on
  // inaccessible terrain. The green base meets the grey meadow without a gap.
  const t=Math.max(0,Math.min(1,-meadowEdgeDistance(x,z)/.35));
  return t*t*(3-2*t);
}

export function meadowOutline(map:MapProjection){
  const lo=-.5,hi=WORLD_SIZE-.5;
  return [[lo,lo],[hi,lo],[hi,hi],[lo,hi]].map(([x,z])=>
    [(map.originX+(x-z)*map.halfTileWidth).toFixed(2),(map.originY+(x+z)*map.halfTileHeight).toFixed(2)].join(",")
  ).join(" ");
}

/** Painterly underlay only: nothing here becomes a playable tile or hit target. */
export function meadowBackdrop(map:MapProjection){
  return `<defs>
    <linearGradient id="three-meadow-floor" x1="8%" y1="18%" x2="88%" y2="88%">
      <stop stop-color="#719a53"/><stop offset=".48" stop-color="#89ad60"/><stop offset="1" stop-color="#658e51"/>
    </linearGradient>
  </defs>
  <polygon points="${meadowOutline(map)}" fill="url(#three-meadow-floor)"/>`;
}
