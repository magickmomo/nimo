import * as T from "three";
import type {GardenSnapshot} from "../../../../../shared/world-model/world-005-view";

const fraction=(value:number)=>value-Math.floor(value);
const hash=(x:number,y:number,seed:number)=>fraction(Math.sin(x*127.1+y*311.7+seed*74.7)*43758.5453);

export function gardenGrass(size:number) {
  const clumpsPerTile=5;
  const bladesPerClump=15;
  const maxBladesPerTile=clumpsPerTile*bladesPerClump;
  const bladeHeight=.24;
  const geometry=new T.PlaneGeometry(.065,bladeHeight,1,3).translate(0,bladeHeight/2,0);
  const time={value:0};
  const walker={value:new T.Vector3()};
  const material=new T.ShaderMaterial({
    side:T.DoubleSide,
    vertexColors:true,
    uniforms:{time,walker,baseColor:{value:new T.Color("#508957")},tipColor:{value:new T.Color("#a9c98a")}},
    vertexShader:`
      uniform float time;
      uniform vec3 walker;
      attribute vec3 instanceColor;
      varying float height;
      varying vec3 bladeTint;
      void main() {
        vec3 origin = instanceMatrix[3].xyz;
        vec4 blade = instanceMatrix * vec4(position, 1.0);
        vec2 away = origin.xz - walker.xz;
        float weight = pow(position.y / ${bladeHeight.toFixed(2)}, 2.0);
        float nearWalker = 1.0 - smoothstep(.05, .8, length(away));
        float broadWave = sin(time * 1.35 + origin.x * 1.7 + origin.z * 1.1);
        float fineWave = sin(time * 2.0 + origin.x * 3.2 - origin.z * 2.4);
        vec2 windDirection = normalize(vec2(.82, .57));
        blade.xz += weight * (
          windDirection * (.075 * broadWave + .032 * fineWave)
          + .20 * nearWalker * away / max(length(away), .05)
        );
        height = position.y / ${bladeHeight.toFixed(2)};
        bladeTint = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * blade;
      }`,
    fragmentShader:`
      uniform vec3 baseColor;
      uniform vec3 tipColor;
      varying float height;
      varying vec3 bladeTint;
      void main() {
        float sunlitTip = smoothstep(.60, 1.0, height);
        vec3 green = mix(baseColor, tipColor, height * .72);
        vec3 gold = vec3(.91, .72, .39);
        vec3 color = mix(green, gold, bladeTint.r * sunlitTip);
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const capacity=(size*size+1)*maxBladesPerTile;
  const mesh=new T.InstancedMesh(geometry,material,capacity);
  mesh.frustumCulled=false;
  const transform=new T.Object3D();

  const petalGeometry=new T.SphereGeometry(.027,5,4);
  const flowerMaterial=new T.MeshStandardMaterial({vertexColors:true,flatShading:true});
  const flowers=new T.InstancedMesh(petalGeometry,flowerMaterial,(size*size+1)*6*6);
  const flowerCenterGeometry=new T.SphereGeometry(.018,5,4);
  const flowerCenters=new T.InstancedMesh(flowerCenterGeometry,flowerMaterial,(size*size+1)*6);
  flowers.frustumCulled=false;
  flowerCenters.frustumCulled=false;

  function update(snapshot:GardenSnapshot) {
    const tiles=Array.from({length:size*size},(_,index)=>({x:index%size,y:Math.floor(index/size)}));
    if (snapshot.expansion.owned) tiles.push(snapshot.expansion);
    const occupied=new Set(snapshot.plots.map(tile=>tile.x+":"+tile.y));
    for(const object of snapshot.objects){
      const {width,height}=object.footprint??{width:1,height:1};
      for(let y=0;y<height;y++)for(let x=0;x<width;x++) occupied.add((object.x+x)+":"+(object.y+y));
    }
    let bladeIndex=0,petalIndex=0,centerIndex=0;
    for (const tile of tiles) {
      if (occupied.has(tile.x+":"+tile.y)) continue;
      for(let clump=0;clump<clumpsPerTile;clump++){
        const clumpX=tile.x+(hash(tile.x,tile.y,clump+1)-.5)*.82;
        const clumpZ=tile.y+(hash(tile.x,tile.y,clump+9)-.5)*.82;
        const clumpSeed=tile.x*17+tile.y*31+clump*7;
        for(let blade=0;blade<bladesPerClump;blade++){
          const seed=clumpSeed+blade+1;
          const angle=hash(tile.x,tile.y,seed+13)*Math.PI*2;
          const radius=Math.sqrt(hash(tile.x,tile.y,seed+27))*.115;
          transform.position.set(clumpX+Math.cos(angle)*radius,0,clumpZ+Math.sin(angle)*radius);
          transform.rotation.y=angle;
          transform.scale.set(.72+hash(tile.x,tile.y,seed+41)*.64,.58+hash(tile.x,tile.y,seed+53)*.72,1);
          transform.updateMatrix();
          mesh.setMatrixAt(bladeIndex,transform.matrix);
          const warmTip=hash(tile.x,tile.y,seed+67)>.90?1:0;
          mesh.setColorAt(bladeIndex,new T.Color().setRGB(.18+warmTip*.73,.48+warmTip*.23,.18-warmTip*.02));
          bladeIndex++;
        }
      }

      if(hash(tile.x,tile.y,89)>.76){
        const flowerCount=hash(tile.x,tile.y,97)>.92?2:1;
        for(let flower=0;flower<flowerCount;flower++){
          const fx=tile.x+(hash(tile.x,tile.y,flower+103)-.5)*.66;
          const fz=tile.y+(hash(tile.x,tile.y,flower+109)-.5)*.66;
          const hue=hash(tile.x,tile.y,flower+127)>.55?"#edd4b6":"#d6b4e4";
          const petalColor=new T.Color(hue);
          for(let petal=0;petal<5;petal++){
            const angle=petal*Math.PI*2/5;
            transform.position.set(fx+Math.cos(angle)*.028,.055,fz+Math.sin(angle)*.028);
            transform.rotation.set(0,0,angle);
            transform.scale.set(1,.7,1);
            transform.updateMatrix();
            flowers.setMatrixAt(petalIndex,transform.matrix);
            flowers.setColorAt(petalIndex,petalColor);
            petalIndex++;
          }
          transform.position.set(fx,.064,fz);
          transform.rotation.set(0,0,0);
          transform.scale.setScalar(.72);
          transform.updateMatrix();
          flowerCenters.setMatrixAt(centerIndex,transform.matrix);
          flowerCenters.setColorAt(centerIndex,new T.Color("#e5b75e"));
          centerIndex++;
        }
      }
    }
    mesh.count=bladeIndex;
    mesh.instanceMatrix.needsUpdate=true;
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    flowers.count=petalIndex;
    flowers.instanceMatrix.needsUpdate=true;
    if(flowers.instanceColor)flowers.instanceColor.needsUpdate=true;
    flowerCenters.count=centerIndex;
    flowerCenters.instanceMatrix.needsUpdate=true;
    if(flowerCenters.instanceColor)flowerCenters.instanceColor.needsUpdate=true;
  }

  return {mesh,flowers,flowerCenters,time,walker,update,close(){
    geometry.dispose();material.dispose();mesh.dispose();
    petalGeometry.dispose();flowerMaterial.dispose();flowers.dispose();
    flowerCenterGeometry.dispose();flowerCenters.dispose();
  }};
}
