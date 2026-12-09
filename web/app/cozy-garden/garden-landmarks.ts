import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PlaneGeometry, SRGBColorSpace, type BufferGeometry, type Scene,
} from "three";
import {makeGardenOracle} from "../world/three-oracle";
import {makeGardenRock,makeGardenVending} from "../world/three-rock-and-vending";
import {seeded} from "../shop-corner/painted-clearing";
import {beds,zones} from "./garden-composition";

export function makeExtraLandmarks(scene:Scene){
  const objects:Group[]=[];
  const box=new BoxGeometry(),round=new IcosahedronGeometry(1,1);
  const stem=new CylinderGeometry(.26,.33,1,5);
  const materials=new Map<number,MeshLambertMaterial>();
  const random=seeded(717);
  function group(name:string,x:number,z:number,yaw=0){
    const g=new Group();g.name=name;g.position.set(x,0,z);g.rotation.y=yaw;scene.add(g);objects.push(g);return g;
  }
  function part(g:Group,c:number,x:number,y:number,z:number,w:number,h:number,d:number,geometry:BufferGeometry=box){
    if(!materials.has(c))materials.set(c,new MeshLambertMaterial({color:c,flatShading:true}));
    const mesh=new Mesh(geometry,materials.get(c));
    mesh.position.set(x,y,z);mesh.scale.set(w,h,d);g.add(mesh);return mesh;
  }

  const vending=makeGardenVending(.10).object;
  vending.position.set(zones.vending.x,0,zones.vending.z);vending.scale.setScalar(.88);scene.add(vending);objects.push(vending);
  const oracle=makeGardenOracle(.32).object;
  oracle.position.set(zones.oracle.x,0,zones.oracle.z);oracle.scale.setScalar(.86);scene.add(oracle);objects.push(oracle);
  const shrine=group("Mossy stones around the Oracle",zones.oracle.x,zones.oracle.z);
  for(const [i,[x,z,s]] of [[-.95,.25,.95],[1.01,-.14,1.1],[-.68,-.62,.62],[.68,.52,.58]].entries()){
    const b=makeGardenRock(`oracle-stone-${i}`).object;
    b.position.set(x,0,z);b.scale.setScalar(s);shrine.add(b);
  }

  for(const b of beds){
    const bed=group("Kitchen allotment",b.x,b.z,-.075);
    part(bed,0x674a32,0,.09,0,1.41,.17,.72);
    for(const d of [-1,1]){
      part(bed,0xaa7950,0,.15,d*.36,1.50,.22,.08);
      part(bed,0x936644,d*.72,.15,0,.083,.22,.74);
      for(const z of [-.355,.355])part(bed,0xb78a5e,d*.68,.15,z,.122,.27,.098);
    }
    for(let x=-.51;x<.6;x+=.26)for(let z of [-.17,.16]){
      const y=.205+random()*.039;
      if(b.crop===3&&random()>.35){
        part(bed,0x836041,x,.177,z,.17,.011,.16,round);
        continue;
      }
      const leafy=[0x719e47,0x8bae58,0x688a46,0x95a950][b.crop];
      for(let j=0;j<3;j++){
        const leaf=part(bed,leafy,x+Math.cos(j*2.09)*.049,y+.05+j*.02,z+Math.sin(j*2.09)*.044,
          .096,.079,.069,round);
        leaf.rotation.y=j*2.09+random();
      }
      if(b.crop===0||b.crop===2){
        part(bed,b.crop===0?0xd89b51:0xc8663c,x+.034,y+.006,z+.04,.063,.064,.058,round);
      }else if(b.crop===1){
        part(bed,0x597b42,x,y+.08,z,.024,.16,.024,stem);
      }
    }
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

  const gallery=group("Gallery wall",zones.gallery.x,zones.gallery.z,.12);
  for(const s of [-1,1]){
    part(gallery,0x886047,s*.80,.76,0,.13,1.52,.15);
    part(gallery,0xa37653,s*.78,.09,0,.25,.17,.24);
  }
  part(gallery,0x946c49,0,1.10,0,1.54,.86,.11);
  part(gallery,0xcc9a62,0,1.11,.068,1.39,.71,.035);
  part(gallery,0x9d6f4a,0,1.57,.035,1.83,.11,.27);
  const paper=document.createElement("canvas");paper.width=384;paper.height=160;
  const ctx=paper.getContext("2d")!;
  ctx.fillStyle="#e3c08a";ctx.fillRect(0,0,384,160);
  [30,145,260].forEach((x,i)=>{
    ctx.fillStyle="#f8e8c3";ctx.fillRect(x,25,92,111);
    ctx.strokeStyle=["#766943","#896957","#62735d"][i];ctx.lineWidth=3;
    ctx.beginPath();
    if(i===0){ctx.arc(x+46,71,16,0,2*Math.PI);ctx.moveTo(x+14,109);ctx.quadraticCurveTo(x+44,81,x+77,108);}
    if(i===1){ctx.moveTo(x+41,112);ctx.quadraticCurveTo(x+62,82,x+48,50);ctx.moveTo(x+51,84);ctx.quadraticCurveTo(x+18,70,x+34,59);}
    if(i===2){ctx.moveTo(x+13,109);ctx.quadraticCurveTo(x+33,60,x+56,103);ctx.quadraticCurveTo(x+71,78,x+80,105);}
    ctx.stroke();
  });
  const texture=new CanvasTexture(paper);texture.colorSpace=SRGBColorSpace;
  const art=new Mesh(new PlaneGeometry(1.30,.56),new MeshBasicMaterial({map:texture}));
  art.position.set(0,1.115,.091);
  gallery.add(art);
  return objects;
}
