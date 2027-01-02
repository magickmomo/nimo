import {Group,Mesh,MeshBasicMaterial,PlaneGeometry} from "three";
import {GrassLayer} from "../../vendor/three-stylized/GrassLayer";
import {objectAt,WORLD_OBJECTS,WORLD_SIZE} from "../../lib/world-map";
import {shopDisplayCenter,SHOP_DISPLAY_DEPTH,SHOP_DISPLAY_WIDTH,SHOP_ID} from "./three-shop-placement";

import {BENCH_ID,insideBenchFootprint} from "./three-garden-placement";
import {meadowEdgeCoverage,meadowEdgeDistance} from "./three-meadow-edge";
import {GRASS_PALETTE} from "./three-meadow-palette";
import {GRASS_CHUNK_SIZE,lockedGrassLayout} from "./locked-grass-layout";
import {DEFAULT_LOCKED_PALETTE,LOCKED_TERRAIN_PALETTES,type LockedTerrainPaletteId} from "./locked-terrain";
import type {MapProjection} from "./three-world-projection";
type Position={x:number;z:number};
const grassStyle={
  shadow:false,brightness:1.05,
  blade:{minWidth:.068,maxWidth:.130,minHeight:.24,maxHeight:.49,lean:.16,segments:3},
  wind:{localSway:true,strength:.106,speed:.92,frequency:.95,turbulence:.24,lean:.045,direction:38},
  lighting:{backlightStrength:.58},
};
const bladeColors=(id:LockedTerrainPaletteId)=>{
  const {bottom,top,backlight}=LOCKED_TERRAIN_PALETTES[id];return {bottom,top,backlight};
};
const naturalCoverage=(x:number,z:number)=>.86+Math.sin(x*.65+z*.31)*Math.cos(z*.52-x*.21)*.12;
const store=WORLD_OBJECTS.find(o=>o.id===SHOP_ID);
const apron=store?shopDisplayCenter(store.x,store.y):null;
const bench=WORLD_OBJECTS.find(o=>o.id===BENCH_ID);

export function grassCoverage(x:number,z:number,exclusions:ReadonlySet<string>){
  const tileX=Math.round(x),tileZ=Math.round(z), key=tileX+":"+tileZ;
  const object=objectAt({x:tileX,y:tileZ});
  if((object&&object.kind!=="plot")||exclusions.has(key))return 0;
  if(apron&&Math.abs(x-apron.x)<SHOP_DISPLAY_WIDTH/2+.10&&Math.abs(z-apron.z)<SHOP_DISPLAY_DEPTH/2+.10)return 0;
  if(bench&&insideBenchFootprint(bench.x,bench.y,x,z))return 0;
  // Broad density changes leave no bare pockets in the meadow.
  return naturalCoverage(x,z)*meadowEdgeCoverage(x,z);
}

export function makeLiveGrass(compact:boolean){
  const center=(WORLD_SIZE-1)/2;
  const geometry=new PlaneGeometry(WORLD_SIZE+3,WORLD_SIZE+3,WORLD_SIZE+3,WORLD_SIZE+3)
    .rotateX(-Math.PI/2).translate(center,0,center);
  const samplingMaterial=new MeshBasicMaterial({visible:false});
  const surface=new Mesh(geometry,samplingMaterial);
  let exclusionMask=new Set<string>(), maskKey="";
  const sample=({position}:{position:Position})=>grassCoverage(position.x,position.z,exclusionMask);
  const layer=new GrassLayer({
    surface,seed:553,density:compact?115:155,...grassStyle,
    coverage:{sample},
    colors:{bottom:GRASS_PALETTE[1],top:GRASS_PALETTE[3],backlight:GRASS_PALETTE[4]},
  });
  // Receive the props’ shadow map without making thousands of dynamic blades cast.
  const receiveShadows=()=>layer.traverse(node=>{if(node instanceof Mesh)node.receiveShadow=true;});
  receiveShadows();
  return {
    layer,
    setExcludedTiles(positions:readonly Position[]){
      const keys=positions.map(({x,z})=>x+":"+z).sort();
      const key=keys.join("|");
      if(key===maskKey)return;
      maskKey=key;
      exclusionMask=new Set(keys);
      layer.refreshLayout();
      receiveShadows();
    },
    dispose(){layer.dispose();geometry.dispose();samplingMaterial.dispose();},
  };
}


/** Use the exact same 3D grass renderer on inaccessible terrain, with a
 * muted palette and camera-bounded instance count. No world tiles are made. */
export function makeLockedGrass(compact:boolean,map:MapProjection){
  const object=new Group();
  const chunks=new Map<string,{layer:GrassLayer;geometry:PlaneGeometry;material:MeshBasicMaterial}>();
  let lastKey="",time=0,paletteId:LockedTerrainPaletteId=DEFAULT_LOCKED_PALETTE;
  const remove=(key:string)=>{
    const chunk=chunks.get(key);
    if(!chunk)return;
    object.remove(chunk.layer);chunk.layer.dispose();
    chunk.geometry.dispose();chunk.material.dispose();chunks.delete(key);
  };
  return {
    object,
    setPalette(id:LockedTerrainPaletteId){
      if(id===paletteId)return;
      paletteId=id;
      // Only shader colour uniforms change. Existing blades stay in place.
      for(const {layer} of chunks.values())layer.setOptions({colors:bladeColors(id)});
    },
    setView(view:{x:number;y:number;width:number;height:number}){
      const layout=lockedGrassLayout(map,view,WORLD_SIZE,compact);
      const keys=layout.chunks.map(c=>c.key+":"+layout.density);
      const nextKey=[...keys].sort().join("|");
      if(nextKey===lastKey)return;
      lastKey=nextKey;
      const keep=new Set(keys);
      for(const key of chunks.keys())if(!keep.has(key))remove(key);
      layout.chunks.forEach((chunk,index)=>{
        const key=keys[index];if(chunks.has(key))return;
        const geometry=new PlaneGeometry(GRASS_CHUNK_SIZE,GRASS_CHUNK_SIZE,GRASS_CHUNK_SIZE,GRASS_CHUNK_SIZE)
          .rotateX(-Math.PI/2).translate(chunk.x+GRASS_CHUNK_SIZE/2,0,chunk.z+GRASS_CHUNK_SIZE/2);
        const material=new MeshBasicMaterial({visible:false});
        const surface=new Mesh(geometry,material);
        const seed=Math.imul(chunk.x*2,73856093)^Math.imul(chunk.z*2,19349663)^553;
        const layer=new GrassLayer({surface,seed,density:layout.density,...grassStyle,
          colors:bladeColors(paletteId),
          coverage:{sample:({position}:{position:Position})=>meadowEdgeDistance(position.x,position.z)>=0?naturalCoverage(position.x,position.z):0},
        });
        layer.update(time);object.add(layer);chunks.set(key,{layer,geometry,material});
      });
    },
    update(value:number){time=value;for(const {layer} of chunks.values())layer.update(value);},
    get bladeCount(){return [...chunks.values()].reduce((n,c)=>n+c.layer.bladeCount,0);},
    dispose(){for(const key of chunks.keys())remove(key);},
  };
}
