import * as T from "three";
import type {GardenSnapshot} from "../../../../../shared/world-model/world-005-view";

const fraction=(value:number)=>value-Math.floor(value);
const hash=(x:number,y:number,seed:number)=>fraction(Math.sin(x*127.1+y*311.7+seed*74.7)*43758.5453);

function makeGrassTuft() {
  const positions:number[]=[];
  const colors:number[]=[];
  const windWeights:number[]=[];
  const indices:number[]=[];
  const shades=["#477844","#568a49","#65964e","#76a457"].map(color=>new T.Color(color));
  const gold=new T.Color("#d9b866");
  const leaves=7;
  for(let leaf=0;leaf<leaves;leaf++){
    const angle=leaf*Math.PI*2/leaves+hash(leaf,3,7)*.35;
    const direction=new T.Vector2(Math.cos(angle),Math.sin(angle));
    const side=new T.Vector2(-direction.y,direction.x);
    const radius=.025+(leaf%2)*.018;
    const baseX=direction.x*radius,baseZ=direction.y*radius;
    const width=.055+(leaf%3)*.009;
    const height=.16+(leaf%3)*.025;
    const lean=.018+(leaf%2)*.012;
    const warm=leaf===1||leaf===5;
    const baseColor=shades[leaf%shades.length];
    const middleColor=shades[(leaf+1)%shades.length];
    const tipColor=warm?gold:middleColor;
    const vertices=[
      [baseX-side.x*width/2,0,baseZ-side.y*width/2],
      [baseX+side.x*width/2,0,baseZ+side.y*width/2],
      [baseX+direction.x*lean,height*.72,baseZ+direction.y*lean],
      [baseX-side.x*width/2,0,baseZ-side.y*width/2],
      [baseX+direction.x*lean,height*.72,baseZ+direction.y*lean],
      [baseX+direction.x*lean*.5,height,baseZ+direction.y*lean*.5],
    ];
    const first=positions.length/3;
    vertices.forEach((vertex,index)=>{
      positions.push(...vertex);
      windWeights.push(index<2||index===3?0:index===5?1:.72);
      const color=index<2||index===3?baseColor:index===5?tipColor:middleColor;
      colors.push(color.r,color.g,color.b);
    });
    indices.push(first,first+1,first+2,first+3,first+4,first+5);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geometry.setAttribute("windWeight",new T.Float32BufferAttribute(windWeights,1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function gardenGrass(size:number) {
  const clumpsPerTile=5;
  const time={value:0};
  const walker={value:new T.Vector3()};
  const geometry=makeGrassTuft();
  const material=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:1});
  material.onBeforeCompile=shader=>{
    shader.uniforms.grassTime=time;
    shader.vertexShader=shader.vertexShader
      .replace("#include <common>","#include <common>\nuniform float grassTime;\nattribute float windWeight;")
      .replace("#include <begin_vertex>",`#include <begin_vertex>
        float broadGust = sin(grassTime * 1.35 + instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 1.1);
        float quickGust = sin(grassTime * 2.1 + instanceMatrix[3].x * 3.2 - instanceMatrix[3].z * 2.4);
        transformed.x += windWeight * (0.12 * broadGust + 0.045 * quickGust);`);
  };
  material.customProgramCacheKey=()=> "world-005-wind-grass-v2";
  const capacity=(size*size+1)*clumpsPerTile;
  const mesh=new T.InstancedMesh(geometry,material,capacity);
  mesh.frustumCulled=false;
  const transform=new T.Object3D();

  const petalGeometry=new T.SphereGeometry(.042,5,4);
  const flowerMaterial=new T.MeshStandardMaterial({vertexColors:true,flatShading:true});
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
    let clumpIndex=0,petalIndex=0,centerIndex=0;
    for(const tile of tiles){
      if(occupied.has(tile.x+":"+tile.y))continue;
      for(let clump=0;clump<clumpsPerTile;clump++){
        const seed=tile.x*19+tile.y*37+clump*11;
        const angle=hash(tile.x,tile.y,seed+1)*Math.PI*2;
        const radius=Math.sqrt(hash(tile.x,tile.y,seed+2))*.34;
        transform.position.set(tile.x+Math.cos(angle)*radius,0,tile.y+Math.sin(angle)*radius);
        transform.rotation.set(0,hash(tile.x,tile.y,seed+3)*Math.PI,0);
        transform.scale.setScalar(.82+hash(tile.x,tile.y,seed+4)*.34);
        transform.updateMatrix();
        mesh.setMatrixAt(clumpIndex++,transform.matrix);
      }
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
    mesh.count=clumpIndex;
    mesh.instanceMatrix.needsUpdate=true;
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
