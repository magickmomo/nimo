import * as T from "three";
import type {GardenSnapshot} from "../../../../../shared/world-model/world-005-view";

export function gardenGrass(size:number) {
  const bladesPerTile=75;
  const geometry=new T.PlaneGeometry(.055,.21,1,3).translate(0,.105,0);
  const time={value:0};
  const walker={value:new T.Vector3()};
  const material=new T.ShaderMaterial({
    side:T.DoubleSide,
    uniforms:{time,walker,baseColor:{value:new T.Color("#508957")},tipColor:{value:new T.Color("#719b63")}},
    vertexShader:`
      uniform float time;
      uniform vec3 walker;
      varying float height;
      void main() {
        vec3 origin = instanceMatrix[3].xyz;
        vec4 blade = instanceMatrix * vec4(position, 1.0);
        vec2 away = origin.xz - walker.xz;
        float weight = pow(position.y / .21, 2.0);
        float bend = 1.0 - smoothstep(.0, .7, length(away));
        blade.xz += weight * (.045 * vec2(sin(time * 2.1 + origin.x * .8 + origin.z), .4)
          + .24 * bend * away / max(length(away), .05));
        height = position.y / .21;
        gl_Position = projectionMatrix * modelViewMatrix * blade;
      }`,
    fragmentShader:`
      uniform vec3 baseColor;
      uniform vec3 tipColor;
      varying float height;
      void main() {
        gl_FragColor = vec4(mix(baseColor,tipColor,height),1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.InstancedMesh(geometry,material,(size*size+1)*bladesPerTile);
  mesh.frustumCulled=false;
  const transform=new T.Object3D();

  function update(snapshot:GardenSnapshot) {
    const tiles=Array.from({length:size*size},(_,index)=>({x:index%size,y:Math.floor(index/size)}));
    if (snapshot.expansion.owned) tiles.push(snapshot.expansion);
    const occupied=new Set(snapshot.plots.map(tile=>tile.x+":"+tile.y));
    for(const object of snapshot.objects){
      const {width,height}=object.footprint??{width:1,height:1};
      for(let y=0;y<height;y++)for(let x=0;x<width;x++) occupied.add((object.x+x)+":"+(object.y+y));
    }
    let index=0;
    for (const tile of tiles) {
      if (occupied.has(tile.x+":"+tile.y)) continue;
      for (let blade=1;blade<=bladesPerTile;blade++) {
        const fraction=(n:number)=>n-Math.floor(n);
        transform.position.set(tile.x+.91*(fraction(blade*.618)-.5),0,tile.y+.91*(fraction(blade*.419)-.5));
        transform.rotation.y=blade*2.4;
        transform.scale.setScalar(.48+fraction(blade*.71)*.6);
        transform.updateMatrix();
        mesh.setMatrixAt(index++,transform.matrix);
      }
    }
    mesh.count=index;
    mesh.instanceMatrix.needsUpdate=true;
  }

  return {mesh,time,walker,update,close(){geometry.dispose();material.dispose();mesh.dispose();}};
}
