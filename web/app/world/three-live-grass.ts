import {Mesh,MeshBasicMaterial,PlaneGeometry} from "three";
import {GrassLayer} from "../../vendor/three-stylized/GrassLayer";
import {WORLD_OBJECTS,WORLD_SIZE} from "../../lib/world-map";
import {shopDisplayCenter,SHOP_DISPLAY_DEPTH,SHOP_DISPLAY_WIDTH,SHOP_ID} from "./three-shop-placement";

import {GRASS_PALETTE} from "./three-meadow-palette";
type Position={x:number;z:number};
const scenery=new Set(WORLD_OBJECTS.map(({x,y})=>x+":"+y));
const store=WORLD_OBJECTS.find(o=>o.id===SHOP_ID);
const apron=store?shopDisplayCenter(store.x,store.y):null;

export function grassCoverage(x:number,z:number,flowers:ReadonlySet<string>){
  const tileX=Math.round(x),tileZ=Math.round(z), key=tileX+":"+tileZ;
  if(tileX<0||tileZ<0||tileX>=WORLD_SIZE||tileZ>=WORLD_SIZE||scenery.has(key)||flowers.has(key))return 0;
  if(apron&&Math.abs(x-apron.x)<SHOP_DISPLAY_WIDTH/2+.10&&Math.abs(z-apron.z)<SHOP_DISPLAY_DEPTH/2+.10)return 0;
  // Broad density changes leave no bare pockets in the meadow.
  const swell=Math.sin(x*.65+z*.31)*Math.cos(z*.52-x*.21);
  return .86+swell*.12;
}

export function makeLiveGrass(compact:boolean){
  const center=(WORLD_SIZE-1)/2;
  const geometry=new PlaneGeometry(WORLD_SIZE,WORLD_SIZE,WORLD_SIZE,WORLD_SIZE)
    .rotateX(-Math.PI/2).translate(center,0,center);
  const samplingMaterial=new MeshBasicMaterial({visible:false});
  const surface=new Mesh(geometry,samplingMaterial);
  let flowerMask=new Set<string>(), maskKey="";
  const sample=({position}:{position:Position})=>grassCoverage(position.x,position.z,flowerMask);
  const layer=new GrassLayer({
    surface,seed:553,density:compact?115:155,shadow:false,brightness:1.05,
    coverage:{sample},
    blade:{minWidth:.068,maxWidth:.130,minHeight:.24,maxHeight:.49,lean:.16,segments:3},
    colors:{bottom:GRASS_PALETTE[1],top:GRASS_PALETTE[3],backlight:GRASS_PALETTE[4]},
    wind:{strength:.21,speed:.83,frequency:.7,turbulence:.085,lean:.10,direction:38},lighting:{backlightStrength:.58},
  });
  return {
    layer,
    setFlowerTiles(positions:readonly Position[]){
      const keys=positions.map(({x,z})=>x+":"+z).sort();
      const key=keys.join("|");
      if(key===maskKey)return;
      maskKey=key;
      flowerMask=new Set(keys);
      layer.refreshLayout();
    },
    dispose(){layer.dispose();geometry.dispose();samplingMaterial.dispose();},
  };
}
