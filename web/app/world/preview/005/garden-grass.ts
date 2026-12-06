import * as T from "three";
import {Grass} from "@/vendor/three-stylized/Grass";
import type {GardenSnapshot} from "../../../../../shared/world-model/world-005-view";

const fraction=(value:number)=>value-Math.floor(value);
const hash=(x:number,y:number,seed:number)=>fraction(Math.sin(x*127.1+y*311.7+seed*74.7)*43758.5453);

// These swatches are shared by the tile tops and the library's blade shader.
export const grassPalette = ["#568b47", "#729f4d", "#91b768", "#aacb65", "#bed77a"] as const;

export function gardenGrass(size: number) {
  // The plane is used only for sampling. The existing tiles provide the visible ground.
  const span = size + 2;
  const center = (size - 1) / 2;
  const geometry = new T.PlaneGeometry(span, span, span, span)
    .rotateX(-Math.PI / 2)
    .translate(center, 0, center);
  const material = new T.MeshBasicMaterial({visible: false});
  const surface = new T.Mesh(geometry, material);
  const mesh = new Grass({
    surface,
    coverage: {sample: () => 0},
    grass: {
      density: 70,
      brightness: .9,
      blade: {minWidth: .055, maxWidth: .105, minHeight: .16, maxHeight: .31, lean: .08},
      colors: {
        bottom: grassPalette[0], ground: grassPalette[1],
        top: grassPalette[3], backlight: grassPalette[4],
      },
      wind: {strength: .16, speed: 1.35, lean: .02},
      lighting: {backlightStrength: .65},
    },
    wildflowers: {enabled: false},
  });
  const transform = new T.Object3D();

  const petalGeometry=new T.SphereGeometry(.042,5,4);
  const flowerMaterial=new T.MeshStandardMaterial({flatShading:true});
  const flowers=new T.InstancedMesh(petalGeometry,flowerMaterial,(size*size+1)*6*6);
  const flowerCenterGeometry=new T.SphereGeometry(.026,5,4);
  const flowerCenters=new T.InstancedMesh(flowerCenterGeometry,flowerMaterial,(size*size+1)*6);
  flowers.frustumCulled=false;
  flowerCenters.frustumCulled=false;

  function update(snapshot:GardenSnapshot) {
    const tiles=Array.from({length:size*size},(_,index)=>({x:index%size,y:Math.floor(index/size)}));
    if(snapshot.expansion.owned)tiles.push(snapshot.expansion);
    const occupied=new Set(snapshot.plots.map(tile=>tile.x+":"+tile.y));
    for(const object of snapshot.objects){
      const {width,height}=object.footprint??{width:1,height:1};
      for(let y=0;y<height;y++)for(let x=0;x<width;x++)occupied.add((object.x+x)+":"+(object.y+y));
    }
    const grassyTiles = new Set(tiles.map(tile => tile.x + ":" + tile.y)
      .filter(key => !occupied.has(key)));
    mesh.setOptions({
      coverage: {
        sample: ({position}) => {
          const x = Math.round(position.x), z = Math.round(position.z);
          if (!grassyTiles.has(x + ":" + z)) return 0;
          if (Math.abs(position.x - x) > .45 || Math.abs(position.z - z) > .45) return 0;
          const patch = Math.sin(position.x * 7 + position.z * 3)
            * Math.cos(position.z * 6 - position.x * 2);
          return .45 + patch * .38;
        },
      },
    });
    let petalIndex=0,centerIndex=0;
    for(const tile of tiles){
      if(occupied.has(tile.x+":"+tile.y))continue;
      if(hash(tile.x,tile.y,89)>.76){
        const flowerCount=hash(tile.x,tile.y,97)>.92?2:1;
        for(let flower=0;flower<flowerCount;flower++){
          const fx=tile.x+(hash(tile.x,tile.y,flower+103)-.5)*.62;
          const fz=tile.y+(hash(tile.x,tile.y,flower+109)-.5)*.62;
          const hue=hash(tile.x,tile.y,flower+127)>.55?"#edd4b6":"#d6b4e4";
          const petalColor=new T.Color(hue);
          for(let petal=0;petal<5;petal++){
            const petalAngle=petal*Math.PI*2/5;
            transform.position.set(fx+Math.cos(petalAngle)*.042,.075,fz+Math.sin(petalAngle)*.042);
            transform.rotation.set(0,0,petalAngle);
            transform.scale.set(1,.72,1);
            transform.updateMatrix();
            flowers.setMatrixAt(petalIndex,transform.matrix);
            flowers.setColorAt(petalIndex,petalColor);
            petalIndex++;
          }
          transform.position.set(fx,.095,fz);
          transform.rotation.set(0,0,0);
          transform.scale.setScalar(.8);
          transform.updateMatrix();
          flowerCenters.setMatrixAt(centerIndex,transform.matrix);
          flowerCenters.setColorAt(centerIndex,new T.Color("#e5b75e"));
          centerIndex++;
        }
      }
    }
    flowers.count=petalIndex;
    flowers.instanceMatrix.needsUpdate=true;
    if(flowers.instanceColor)flowers.instanceColor.needsUpdate=true;
    flowerCenters.count=centerIndex;
    flowerCenters.instanceMatrix.needsUpdate=true;
    if(flowerCenters.instanceColor)flowerCenters.instanceColor.needsUpdate=true;
  }

  return {mesh,flowers,flowerCenters,update,close(){
    mesh.dispose();geometry.dispose();material.dispose();
    petalGeometry.dispose();flowerMaterial.dispose();flowers.dispose();
    flowerCenterGeometry.dispose();flowerCenters.dispose();
  }};
}
