import type {MapProjection} from "./three-world-projection";

export const GRASS_CHUNK_SIZE=8;
export type GrassChunk={key:string;x:number;z:number};
type View={x:number;y:number;width:number;height:number};

/** Project camera corners back onto the ground, then choose the visible
 * non-playable chunks. Align the chunk grid to tile boundaries, not camera
 * coordinates, so grass is stationary when the character walks. */
export function lockedGrassLayout(map:MapProjection,view:View,worldSize:number,compact:boolean){
  const extX=view.width/2+map.halfTileWidth,extY=view.height/2+map.halfTileHeight;
  const inverse=(px:number,py:number)=>{
    const d=(px-map.originX)/map.halfTileWidth,s=(py-map.originY)/map.halfTileHeight;
    return {x:(s+d)/2,z:(s-d)/2};
  };
  const corners=[inverse(view.x-extX,view.y-extY),inverse(view.x-extX,view.y+extY),
    inverse(view.x+extX,view.y-extY),inverse(view.x+extX,view.y+extY)];
  const index=(value:number)=>Math.floor((value+.5)/GRASS_CHUNK_SIZE);
  const minX=index(Math.min(...corners.map(p=>p.x))),maxX=index(Math.max(...corners.map(p=>p.x)));
  const minZ=index(Math.min(...corners.map(p=>p.z))),maxZ=index(Math.max(...corners.map(p=>p.z)));
  const chunks:GrassChunk[]=[];
  const middle=inverse(view.x,view.y);
  // Only chunks whose projected bounds reach the viewport. A final cap
  // protects extremely wide windows; the muted underlay is always present.
  for(let i=minX;i<=maxX;i++)for(let j=minZ;j<=maxZ;j++){
    const x=i*GRASS_CHUNK_SIZE-.5,z=j*GRASS_CHUNK_SIZE-.5;
    if(x>=-.5&&z>=-.5&&x+GRASS_CHUNK_SIZE<=worldSize-.5&&z+GRASS_CHUNK_SIZE<=worldSize-.5)continue;
    const cx=x+GRASS_CHUNK_SIZE/2,cz=z+GRASS_CHUNK_SIZE/2;
    const px=map.originX+(cx-cz)*map.halfTileWidth,py=map.originY+(cx+cz)*map.halfTileHeight;
    if(Math.abs(px-view.x)>extX+GRASS_CHUNK_SIZE*map.halfTileWidth||
       Math.abs(py-view.y)>extY+GRASS_CHUNK_SIZE*map.halfTileHeight)continue;
    chunks.push({key:i+":"+j,x,z});
  }
  chunks.sort((a,b)=>Math.hypot(a.x+4-middle.x,a.z+4-middle.z)-Math.hypot(b.x+4-middle.x,b.z+4-middle.z));
  const visible=chunks.slice(0,compact?48:80);
  // Every visible patch uses the same blade geometry and wind. At overview
  // zoom, lower the instance density rather than growing the GPU budget.
  const maxBlades=compact?65000:140000;
  const allowed=maxBlades/Math.max(1,visible.length*GRASS_CHUNK_SIZE**2);
  const density=[compact?115:155,80,48,24,12,6,3].find(n=>n<=allowed)??1;
  return {chunks:visible,density,maxBlades};
}
