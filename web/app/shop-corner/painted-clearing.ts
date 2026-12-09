import {
  CanvasTexture, Color, DoubleSide, InstancedMesh, Mesh, MeshLambertMaterial, Object3D,
  PlaneGeometry, SRGBColorSpace, Vector3, type Scene,
} from "three";
import {gardenPaths,hasGardenProp} from "../cozy-garden/garden-composition";

export function seeded(seed:number){
  return ()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
}

const span=70;
const ribbon=[
  {x:5.7,z:8.8,w:.91}, {x:4.0,z:6.9,w:.83}, {x:2.7,z:5.3,w:.96},
  {x:1.2,z:4.30,w:1.02}, {x:-.38,z:3.55,w:1.26}, {x:-1.92,z:3.16,w:1.06},
  {x:-2.3,z:2.49,w:1.05}, {x:-2.1,z:1.42,w:1.08}, {x:-1.5,z:.25,w:.85},
];
const spur=[
  {x:1.2,z:4.3,w:.73}, {x:1.80,z:2.6,w:.65}, {x:2.65,z:1.7,w:.65},
  {x:3.12,z:.24,w:.60}, {x:3.52,z:-.92,w:.60},
];
function pathSampler(paths:readonly (readonly {x:number;z:number;w:number}[])[]){
  const segments=paths.flatMap(path=>path.slice(1).map((b,i)=>{
    const a=path[i],dx=b.x-a.x,dz=b.z-a.z,r=Math.max(a.w,b.w)+.66;
    return {a,dx,dz,q:1/(dx*dx+dz*dz),dw:b.w-a.w,
      left:Math.min(a.x,b.x)-r,right:Math.max(a.x,b.x)+r,
      near:Math.min(a.z,b.z)-r,far:Math.max(a.z,b.z)+r};
  }));
  return (x:number,z:number)=>{
    let distance=.66;
    for(const s of segments){
      if(x<s.left||x>s.right||z<s.near||z>s.far)continue;
      const dx=x-s.a.x,dz=z-s.a.z;
      const t=Math.max(0,Math.min(1,(dx*s.dx+dz*s.dz)*s.q));
      distance=Math.min(distance,Math.hypot(dx-s.dx*t,dz-s.dz*t)-(s.a.w+s.dw*t));
    }
    return distance;
  };
}

export function addPaintedClearing(scene:Scene,full=false){
  const pathDistance=pathSampler(full?gardenPaths:[ribbon,spur]);
  const canvas=document.createElement("canvas");
  const resolution=1100, crop=full?34:21;
  canvas.width=canvas.height=resolution;
  const ctx=canvas.getContext("2d")!;
  const paper=ctx.createImageData(resolution,resolution),rand=seeded(170);
  for(let j=0;j<resolution;j++)for(let i=0;i<resolution;i++){
    const x=(i/resolution-.5)*crop,z=(j/resolution-.5)*crop;
    const stipple=(rand()-.5)*11;
    const meadow=Math.sin(x*.88+Math.cos(z*.6))*7+Math.sin(z*1.1-x*.7)*5+
      Math.sin(x*2.6+z*.88)*4+Math.cos(x*4.5-z*2.03)*2;
    const edge=pathDistance(x,z)+Math.sin(x*13+z*8)*.066+Math.sin(z*25-x*19)*.029;
    const t=Math.max(0,Math.min(1,(-edge+.08)/.27));
    const blend=t*t*(3-2*t);
    const loam=Math.sin(x*1.77+z*2.45)*6+Math.sin(x*5.41-z*3.3)*3;
    const k=(j*resolution+i)*4;
    const border=full?Math.max(0,Math.min(1,(crop*.5-Math.max(Math.abs(x),Math.abs(z)))/2.25)):1;
    paper.data[k]=128+meadow*1.92+stipple+(195+loam-128-meadow*1.92)*blend;
    paper.data[k+1]=146+meadow*.91+stipple+(151+loam-146-meadow*.91)*blend;
    paper.data[k+2]=72+meadow*.49+stipple*.5+(92+loam-72-meadow*.49)*blend;
    if(full&&border<1){
      paper.data[k]=paper.data[k]*border+135*(1-border);
      paper.data[k+1]=paper.data[k+1]*border+152*(1-border);
      paper.data[k+2]=paper.data[k+2]*border+82*(1-border);
    }
    paper.data[k+3]=255;
  }
  ctx.putImageData(paper,0,0);
  const texture=new CanvasTexture(canvas);texture.colorSpace=SRGBColorSpace;texture.anisotropy=8;
  const ground=new Mesh(new PlaneGeometry(span,span),new MeshLambertMaterial({color:0x879852}));
  const detail=new Mesh(new PlaneGeometry(crop,crop),new MeshLambertMaterial({map:texture}));
  ground.rotation.x=detail.rotation.x=-Math.PI/2;
  ground.position.y=-.014;detail.position.y=-.008;
  ground.receiveShadow=detail.receiveShadow=true;
  scene.add(ground,detail);

  const grassGeo=new PlaneGeometry(1,1,1,3),positions=grassGeo.attributes.position;
  for(let i=0;i<positions.count;i++){
    const h=positions.getY(i)+.5;
    positions.setXYZ(i,positions.getX(i)*(1-h*.94)+h*h*.4,h,h*h*.40);
  }
  grassGeo.computeVertexNormals();
  const grass=new InstancedMesh(grassGeo,new MeshLambertMaterial({side:DoubleSide}),11200);
  const blade=new Object3D(),color=new Color();
  const greens=[0x7e9b47,0x99ad55,0xaeb969,0x6c8a49,0x8cab4b,0xc1bd70];
  let count=0;
  for(let c=0;c<(full?1520:1380);c++){
    const x=rand()*(full?24:21)-(full?12:10.5),z=rand()*(full?22:20)-(full?10.8:9.1),d=pathDistance(x,z);
    if((d<-.34&&rand()>.023)||(full?hasGardenProp(x,z):(Math.abs(x+2.65)<2.10&&z> -3.1&&z<1.06)))continue;
    if(d>.24&&rand()<.18+.18*Math.sin(z*1.2+x*.7))continue;
    const h=(.10+.38*rand())*(d<.1?.49:1);
    for(let j=0;j<7;j++){
      blade.position.set(x+(rand()-.5)*.29,0,z+(rand()-.5)*.29);
      const size=h*(.64+rand()*.55);blade.scale.set(.05+rand()*.092,size,size*.53);
      blade.rotation.set(0,rand()*Math.PI*2,(rand()-.5)*.42);blade.updateMatrix();
      grass.setMatrixAt(count,blade.matrix);
      grass.setColorAt(count,color.setHex(greens[Math.floor(rand()*greens.length)]));count++;
    }
  }
  grass.count=count;grass.receiveShadow=true;scene.add(grass);
  return {pathDistance,focus:full?new Vector3(-.65,1.3,.18):new Vector3(-.50,1.35,.76)};
}
