import {Mesh,MeshBasicMaterial,PlaneGeometry} from "three";
import {GrassLayer} from "../../vendor/three-stylized/GrassLayer";
import {objectAt,WORLD_OBJECTS,WORLD_SIZE} from "../../lib/world-map";
import {shopDisplayCenter,SHOP_DISPLAY_DEPTH,SHOP_DISPLAY_WIDTH,SHOP_ID} from "./three-shop-placement";

import {BENCH_ID,insideBenchFootprint} from "./three-garden-placement";
import {meadowEdgeCoverage} from "./three-meadow-edge";
import {onConceptPath,onConceptProp} from "../garden-layout/layout-concept";
import {GRASS_PALETTE} from "./three-meadow-palette";
type Position={x:number;z:number};
const store=WORLD_OBJECTS.find(o=>o.id===SHOP_ID);
const apron=store?shopDisplayCenter(store.x,store.y):null;
const bench=WORLD_OBJECTS.find(o=>o.id===BENCH_ID);

export function grassCoverage(x:number,z:number,exclusions:ReadonlySet<string>,concept=false){
  const tileX=Math.round(x),tileZ=Math.round(z), key=tileX+":"+tileZ;
  if(exclusions.has(key))return 0;
  if(concept){
    if(onConceptPath(x,z)||onConceptProp(x,z))return 0;
  }else{
    if(objectAt({x:tileX,y:tileZ}))return 0;
    if(apron&&Math.abs(x-apron.x)<SHOP_DISPLAY_WIDTH/2+.10&&Math.abs(z-apron.z)<SHOP_DISPLAY_DEPTH/2+.10)return 0;
    if(bench&&insideBenchFootprint(bench.x,bench.y,x,z))return 0;
  }
  // Broad density changes leave no bare pockets in the meadow.
  const swell=Math.sin(x*.65+z*.31)*Math.cos(z*.52-x*.21);
  return (.86+swell*.12)*meadowEdgeCoverage(x,z);
}

export function makeLiveGrass(compact:boolean,concept=false){
  const center=(WORLD_SIZE-1)/2;
  const geometry=new PlaneGeometry(WORLD_SIZE+3,WORLD_SIZE+3,WORLD_SIZE+3,WORLD_SIZE+3)
    .rotateX(-Math.PI/2).translate(center,0,center);
  const samplingMaterial=new MeshBasicMaterial({visible:false});
  const surface=new Mesh(geometry,samplingMaterial);
  let exclusionMask=new Set<string>(), maskKey="";
  const sample=({position}:{position:Position})=>grassCoverage(position.x,position.z,exclusionMask,concept);
  const layer=new GrassLayer({
    surface,seed:553,density:compact?115:155,shadow:false,brightness:1.05,
    coverage:{sample},
    blade:{minWidth:.068,maxWidth:.130,minHeight:.24,maxHeight:.49,lean:.16,segments:3},
    colors:{bottom:GRASS_PALETTE[1],top:GRASS_PALETTE[3],backlight:GRASS_PALETTE[4]},
    wind:{localSway:true,strength:.106,speed:.92,frequency:.95,turbulence:.24,lean:.045,direction:38},lighting:{backlightStrength:.58},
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
