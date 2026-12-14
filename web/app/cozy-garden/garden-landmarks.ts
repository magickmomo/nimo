import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PlaneGeometry, SRGBColorSpace, type BufferGeometry, type Scene,
} from "three";
import {zones} from "./garden-composition";

export function makeExtraLandmarks(scene:Scene){
  const objects:Group[]=[];
  const box=new BoxGeometry(),round=new IcosahedronGeometry(1,1);
  const materials=new Map<number,MeshLambertMaterial>();
  function group(name:string,x:number,z:number,yaw=0){
    const g=new Group();g.name=name;g.position.set(x,0,z);g.rotation.y=yaw;scene.add(g);objects.push(g);return g;
  }
  function part(g:Group,c:number,x:number,y:number,z:number,w:number,h:number,d:number,geometry:BufferGeometry=box){
    if(!materials.has(c))materials.set(c,new MeshLambertMaterial({color:c,flatShading:true}));
    const mesh=new Mesh(geometry,materials.get(c));
    mesh.position.set(x,y,z);mesh.scale.set(w,h,d);g.add(mesh);return mesh;
  }

  const arch=group("Timber entrance arch",zones.entrance.x,zones.entrance.z,-.18);
  for(const s of [-1,1]){
    part(arch,0x88623f,s*.78,1.00,0,.18,1.98,.19).rotation.z=s*.023;
    part(arch,0xa99372,s*.78,.10,0,.30,.20,.31);
    part(arch,0xa7764b,s*.61,1.77,0,.10,.60,.10).rotation.z=-s*.53;
  }
  part(arch,0xa4754b,0,2.02,0,1.90,.167,.23);
  for(const s of [-1,1]){
    part(arch,0x956345,s*.49,2.18,0,1.09,.10,.38).rotation.z=-s*.25;
  }
  for(let i=0;i<11;i++){
    const x=.15+i*.06;
    part(arch,[0x668346,0x879c50,0xa2a65b][i%3],x,2.02+(i%4)*.056,.12,
      .144,.102,.135,round);
    if(i%3===0)part(arch,0xf2dfae,x,2.12,.19,.047,.043,.044,round);
  }

  return objects;
}
