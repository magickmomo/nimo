import {
  ACESFilmicToneMapping, AmbientLight, BoxGeometry, Color, CylinderGeometry, DirectionalLight,
  DodecahedronGeometry, FogExp2, Group, HemisphereLight, IcosahedronGeometry, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, OrthographicCamera, PCFShadowMap, PointLight,
  Scene, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer, type Object3D,
} from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {makeGardenBench,makeGardenWell} from "../world/three-garden-props";
import {makeGardenToneRamp} from "../world/three-illustrated-style";
import {loadThreeNimo} from "../world/three-nimo";
import {loadThreeShop} from "../world/three-shop";
import {makeFruitTree} from "../world/three-tree";
import {addPaintedClearing,seeded} from "./painted-clearing";

import {makeExtraLandmarks} from "../cozy-garden/garden-landmarks";
import {framingTrees,orchardTrees,zones} from "../cozy-garden/garden-composition";

function dressCorner(scene:Scene,full:boolean){
  const rng=seeded(65),decor=new Group();
  const palette=new Map<number,MeshLambertMaterial>();
  const material=(c:number)=>{
    if(!palette.has(c))palette.set(c,new MeshLambertMaterial({color:c,flatShading:true}));
    return palette.get(c)!;
  };
  const block=new BoxGeometry(),leaf=new IcosahedronGeometry(1,1);
  const bloom=new SphereGeometry(1,6,5),stake=new CylinderGeometry(.5,.64,1,7);
  function part(parent:Object3D,geo:BoxGeometry|IcosahedronGeometry|SphereGeometry|CylinderGeometry,
    tint:number,x:number,y:number,z:number,w:number,h:number,d:number){
    const m=new Mesh(geo,material(tint));m.position.set(x,y,z);m.scale.set(w,h,d);parent.add(m);return m;
  }
  function shrubs(x:number,z:number,r:number,splash=false){
    for(let i=0;i<7;i++){
      const a=rng()*Math.PI*2,t=r*(.29+rng()*.56),s=r*(.25+rng()*.43);
      part(decor,leaf,(splash?[0x9aaf58,0x77944c,0xa3ac52]:[0x586f3c,0x7f9850,0x647f44])[i%3],
        x+Math.cos(a)*t,s*.31,z+Math.sin(a)*t,s*1.21,s*.76,s*.9).rotation.y=a;
    }
  }
  const stones=new DodecahedronGeometry(1,0);
  for(const [x,z,s] of (full?[[-5.2,2,.29],[-4.9,2.25,.26],[-2.98,4.40,.27],[1.15,.73,.22],[.89,.87,.20],[2.74,-3.23,.32],[3.17,-3.79,.27],[-3.18,-3.01,.24],[6.68,2.9,.5],[-4.92,5.2,.49]]:[[-4.08,2.92,.33],[-4.2,3.36,.22],[.55,4.18,.32],[.94,4.43,.25],[1.37,4.79,.28],
    [2.60,3.60,.27],[2.98,3.88,.25],[3.96,5.32,.22],[-3.67,6.04,.54],[4.67,3.63,.51],[-.86,2.94,.27],[-.53,3.18,.21]])){
    const rock=new Mesh(stones,material(0xb2a187));rock.position.set(x,.047,z);
    rock.scale.set(s,s*.39,s*.86);rock.rotation.y=rng()*Math.PI;decor.add(rock);
  }
  for(const [x,z,r] of (full?[[-6.24,.49,.85],[-5.83,1.32,.60],[-5.15,2.94,.43],[-5.12,5.35,.68],[-3.75,6.75,.54],[-.81,5.43,.42],[.3,3.92,.57],[.84,2.69,.54],[-1.37,-.60,.42],[-2.71,-2.29,.54],[-1.32,-2.68,.46],[-4.39,-4.76,.65],[3.49,-3.53,.41],[4.83,-5.18,.84],[5.63,-4.60,.58],[6.66,-2.18,.63],[-8.16,3.61,.96],[-7.64,4.30,.70],[6.72,5.03,.74],[7.13,3.91,.94]]:[[-4.85,1,.83],[-4,2.09,.49],[-4.52,3.60,.66],[-3.65,5.8,.77],[-1.10,5.11,.59],[-1.53,5.42,.41],
    [.58,1.53,.67],[.36,1.02,.58],[4.76,3.69,.73],[5.48,3.25,.82],[4.75,-.48,.60],[5.21,1.05,.68],
    [1.1,-3.64,1.04],[2.24,-3.50,1.0],[4.89,-3.22,1.11],[-6.06,-1.80,.94],[-6.2,1,.95]]))shrubs(x,z,r,rng()>.4);
  function flowers(x:number,z:number,n:number,tint:number){
    for(let j=0;j<n;j++){
      const xx=x+(rng()-.5)*.90,zz=z+(rng()-.5)*.77,h=.16+rng()*.24,petal=.032+rng()*.017;
      part(decor,stake,0x6c823b,xx,h*.48,zz,.022,h,.022).rotation.z=(rng()-.5)*.14;
      for(let p=0;p<5;p++){
        const angle=p*1.2566+j*.57;
        const m=part(decor,bloom,tint,xx+Math.cos(angle)*petal*.92,h+.007,
          zz+Math.sin(angle)*petal*.77,petal,.021,petal*.67);m.rotation.y=-angle;
      }
      part(decor,bloom,0xf4c26a,xx,h+.023,zz,.028,.023,.023);
    }
  }
  if(full){
    flowers(-5.45,1.65,12,0xffefcb);flowers(-3.92,3.13,10,0xffefd6);flowers(-4.10,5.76,10,0xe6af58);
    flowers(.65,3.50,10,0xffedc9);flowers(-.85,-1.97,9,0xc7a0cf);flowers(3.11,-3.83,9,0xc6a4d4);
    flowers(5.82,.29,11,0xffe7bb);flowers(6.54,4.82,10,0xf3dc9b);flowers(2.37,.25,8,0xfff1d3);
  }else{
  flowers(-3.44,2.75,10,0xfff0d0);flowers(-4.55,3.61,12,0xffefcb);flowers(-.89,1.69,11,0xc7a0cf);
  flowers(-1.11,5.02,12,0xf8edce);flowers(2.42,4.13,11,0xffefd1);flowers(4.45,3.49,12,0xe5b05c);
  flowers(.56,1.59,9,0xffeac2);flowers(4.80,-.02,9,0xffe9c0);
  // One glowing lantern at the approach rather than a row of identical street lights.
  }
  const lx=full?-5.28:-3.73,lz=full?1.60:1.99;
  part(decor,stake,0x735036,lx,.76,lz,.19,1.52,.19);
  part(decor,block,0x805238,lx+.21,1.48,lz,.51,.105,.102);
  part(decor,block,0x45392e,lx+.36,1.37,lz,.042,.28,.042);
  const cap=new CylinderGeometry(.064,.145,.11,4);
  const top=part(decor,cap,0x594238,lx+.36,1.24,lz,1,1,1);top.rotation.y=Math.PI/4;
  const lit=new Mesh(block,new MeshBasicMaterial({color:0xffcb78}));lit.position.set(lx+.36,1.06,lz);
  lit.scale.set(.19,.23,.19);decor.add(lit);
  part(decor,block,0x523b30,lx+.36,.933,lz,.222,.052,.222);
  for(const a of [-1,1])for(const b of [-1,1])part(decor,block,0x785438,lx+.36+a*.094,1.065,lz+b*.094,.019,.22,.019);
  const lamp=new PointLight(0xffa451,2.7,2.3,2);lamp.position.set(lx+.38,1.03,lz+.13);
  scene.add(lamp,decor);
  decor.traverse(node=>{if(node instanceof Mesh){node.receiveShadow=true;node.castShadow=node.scale.lengthSq()>.065;}});
}

export async function createShopCorner(host:HTMLDivElement,isCancelled:()=>boolean,full=false){
  const renderer=new WebGLRenderer({antialias:true,alpha:false,powerPreference:"low-power"});
  renderer.outputColorSpace=SRGBColorSpace;
  renderer.toneMapping=ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.09;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=PCFShadowMap;renderer.shadowMap.autoUpdate=false;
  const scene=new Scene();
  scene.background=new Color(0x9da984);scene.fog=new FogExp2(0xb5bf9c,.019);
  const camera=new OrthographicCamera(-8,8,5,-5,.1,90);
  const {focus}=addPaintedClearing(scene,full);
  scene.add(new HemisphereLight(0xfff4e8,0xafa774,1.65),new AmbientLight(0xffe7ce,.33));
  const sun=new DirectionalLight(0xffe1bb,2.35);
  sun.position.set(3.8,7.8,10.8);sun.target.position.set(-.6,0,1);
  sun.castShadow=true;sun.shadow.mapSize.setScalar(1536);
  Object.assign(sun.shadow.camera,{left:full?-13:-9,right:full?13:9,top:full?12:8,bottom:full?-12:-8,near:.5,far:27});
  sun.shadow.bias=-.00033;sun.shadow.normalBias=.024;sun.shadow.radius=2.5;
  scene.add(sun,sun.target);
  const pose=full?new Vector3(6.4,10.3,17.4):new Vector3(9.6,8.8,13.9);
  camera.position.copy(focus).add(pose);
  const controls=new OrbitControls(camera,renderer.domElement);
  controls.target.copy(focus);
  controls.enablePan=false;controls.enableDamping=true;controls.dampingFactor=.10;
  controls.minAzimuthAngle=full?.11:.31;controls.maxAzimuthAngle=.83;
  controls.minPolarAngle=full?.89:.98;controls.maxPolarAngle=1.22;
  controls.minZoom=.89;controls.maxZoom=full?2.3:1.55;
  function casts(group:Object3D){
    group.traverse(part=>{
      if(part instanceof Mesh&&part.visible&&!part.userData.gardenOutline) {
        const surfaces=Array.isArray(part.material)?part.material:[part.material];
        surfaces.forEach(surface=>{if(surface.opacity===1&&!surface.alphaMap&&surface.alphaTest===0)surface.transparent=false;});
        part.castShadow=part.receiveShadow=surfaces.some(surface=>!(surface instanceof MeshBasicMaterial));
      }
    });
  }
  const treeNodes=[
    [-4.69,-2.48,3.33,"amber"],[-.18,-2.51,2.64,"amber"],[4.15,-3.49,2.78,"red"],
    [-7.34,-4.11,2.81,"amber"],[-3.07,-5.34,2.92,"blue"],[.94,-5.11,2.71,"red"],
    [7.12,-5.79,2.8,"amber"],[-6.48,2.32,2.13,"red"],
    [-10.16,-4.1,3.12,"red"],[-7.3,-7.5,3.8,"amber"],[-2.7,-7.8,3.6,"amber"],[3.05,-7.5,3.65,"amber"],[7.8,-8.15,3.32,"amber"],
  ] as const;
  for(const [idx,[x,z,scale,fruit]] of (full?[...orchardTrees,...framingTrees]:treeNodes).entries()){
    const tree=makeFruitTree(`corner-tree-${idx}`,fruit).object;
    tree.position.set(x,0,z);tree.scale.set(scale*(idx===0?1.25:1),scale,scale*1.20);
    tree.rotation.y=idx*.71;
    tree.traverse(node=>{
      if(!(node instanceof Mesh))return;
      if(node.name.startsWith("decorative-")){
        node.visible=idx<(full?5:8);
        node.scale.multiplyScalar(.58);
      }else if(node.geometry.type==="CylinderGeometry"&&node.geometry.parameters.height<.14){
        node.visible=false;
      }else if(node.geometry.type==="IcosahedronGeometry"&&node.material instanceof MeshLambertMaterial){
        const palette=[0x96a44f,0x688a48,0x779c5c,0xb4a65e,0x5f8759,0xa98674,0x6e8b53,0xb98c7c];
        node.material.color.lerp(new Color(palette[idx%palette.length]),idx===7?.69:.45);
      }
    });
    casts(tree);scene.add(tree);
  }
  const bench=makeGardenBench().object;
  bench.position.set(full?zones.bench.x:.60,0,full?zones.bench.z:-.50);bench.rotation.y=full?-.21:.14;casts(bench);scene.add(bench);
  const well=makeGardenWell().object;
  well.scale.setScalar(1.60);well.position.set(full?zones.well.x:3.67,0,full?zones.well.z:-1.21);well.rotation.y=.19;casts(well);scene.add(well);
  dressCorner(scene,full);
  if(full)makeExtraLandmarks(scene).forEach(casts);

  const ramp=makeGardenToneRamp();
  let raf=0,observer:ResizeObserver|undefined;
  const dispose=()=>{
    cancelAnimationFrame(raf);observer?.disconnect();controls.dispose();
    scene.traverse(node=>{if(node instanceof Mesh){
      node.geometry.dispose();
      for(const m of Array.isArray(node.material)?node.material:[node.material]){
        if("map" in m)m.map?.dispose();m.dispose();
      }
    }});
    ramp.dispose();sun.shadow.dispose();renderer.dispose();renderer.domElement.remove();
  };
  const [shop,nimo]=await Promise.allSettled([loadThreeShop(),loadThreeNimo(ramp,()=>false,()=>{})]);
  if(shop.status==="fulfilled"){
    shop.value.rotation.y=-.40;
    shop.value.position.set(full?zones.shop.x:-2.83,0,full?zones.shop.z:-.65);casts(shop.value);scene.add(shop.value);
  }
  if(nimo.status==="fulfilled"&&nimo.value){
    nimo.value.place(full?zones.nimo.x:.29,full?zones.nimo.z:3.35,"idle",0,0,0,false,false,0);
    nimo.value.object.scale.setScalar(1.12);casts(nimo.value.object);scene.add(nimo.value.object);
  }
  if(isCancelled()||shop.status==="rejected"){
    dispose();
    if(shop.status==="rejected")throw shop.reason;
    return;
  }
  host.append(renderer.domElement);
  const resize=()=>{
    const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),aspect=w/h,mobile=aspect<1;
    const half=full?Math.max(6.08,7.83/aspect):mobile?Math.max(5.9,4.78/aspect):Math.max(4.72,6.82/aspect);
    camera.left=-half*aspect;camera.right=half*aspect;
    camera.top=half;camera.bottom=-half;camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.6));renderer.setSize(w,h);
  };
  resize();observer=new ResizeObserver(resize);observer.observe(host);
  renderer.shadowMap.needsUpdate=true;
  const reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const draw=(now:number)=>{
    if(nimo.status==="fulfilled")nimo.value?.pose(now/1000,reduce);
    controls.update();renderer.render(scene,camera);raf=requestAnimationFrame(draw);
  };
  draw(0);
  return {dispose,zoom(multiplier:number){
    camera.zoom=Math.min(controls.maxZoom,Math.max(controls.minZoom,camera.zoom*multiplier));camera.updateProjectionMatrix();
  },reset(){controls.target.copy(focus);camera.position.copy(focus).add(pose);camera.zoom=1;camera.updateProjectionMatrix();controls.update();}};
}
