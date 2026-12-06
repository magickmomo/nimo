import * as T from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {gardenBorder,type GardenSnapshot} from "../../../../../shared/world-model/world-005-view";

import {gardenGrass} from "./garden-grass";
import {gardenModels} from "./garden-models";
import {gardenShop,gardenWell} from "./garden-props";
import {defaultRenderSettings,type RenderSettings} from "./render-settings";

export type {GardenSnapshot};
type Point=GardenSnapshot["position"];

// Grass swatches and object colours from the live isometric garden.
const grassTiles=["#a9c98a","#adc98c","#b6cd91","#a5c587","#b0ca8c"];

export function mountGarden(host:HTMLDivElement) {
  let settings={...defaultRenderSettings};
  let renderer=new T.WebGLRenderer({antialias:settings.antialias,alpha:true});
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  host.append(renderer.domElement);
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(38,1,0.1,100);
  camera.position.set(2.5,12,8.4);
  let controls=new OrbitControls(camera,renderer.domElement);
  controls.target.set(2.5,0,2.5);
  controls.enableDamping=true;
  controls.minDistance=4;
  controls.maxDistance=40;
  controls.maxPolarAngle=Math.PI/2.2;
  scene.add(new T.HemisphereLight("#fff9ef","#719b63",1.8));
  const sun=new T.DirectionalLight("#fff1db",1.2);
  sun.position.set(1,9,5);
  sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-8,right:8,top:8,bottom:-8});
  sun.shadow.mapSize.set(1024,1024);
  scene.add(sun);
  const terrain=new T.Group(), nimo=new T.Group();
  const grass=gardenGrass(6);
  scene.add(terrain,grass.mesh,grass.flowers,grass.flowerCenters,nimo);
  function mesh(group:T.Group,geometry:T.BufferGeometry,color:string,x:number,y:number,z:number) {
    const m=new T.Mesh(geometry,new T.MeshStandardMaterial({color,flatShading:settings.flatShading}));
    m.position.set(x,y,z);
    m.castShadow=true;
    m.receiveShadow=true;
    group.add(m);
    return m;
  }
  const box=(g:T.Group,color:string,x:number,y:number,z:number,w:number,h:number,d:number)=>
    mesh(g,new T.BoxGeometry(w,h,d),color,x,y,z);
  const globe=(g:T.Group,color:string,x:number,y:number,z:number,r:number)=>
    mesh(g,new T.IcosahedronGeometry(r,2),color,x,y,z);
  function clear(group:T.Group){
    for(const child of [...group.children]){
      child.traverse(object=>{if(object instanceof T.Mesh){object.geometry.dispose();for(const material of (Array.isArray(object.material)?object.material:[object.material]))material.dispose();}});
      child.removeFromParent();
    }
  }
  let latestSnapshot:GardenSnapshot|undefined;
  const models=gardenModels(()=>{if(latestSnapshot)draw(latestSnapshot);});
  globe(nimo,"#f5e8c7",0,.25,0,.22).scale.y=1.16;
  box(nimo,"#38354e",0,.29,.182,.25,.13,.10);
  globe(nimo,"#f6e5a6",.055,.29,.235,.018);
  globe(nimo,"#f6e5a6",-.055,.29,.235,.018);
  const tree=(x:number,z:number,small:boolean)=>{
    if(models.place("oak",terrain,x,z,small?.48:.96,small?.60:1.4,settings.flatShading))return;
    box(terrain,"#75553c",x,.31,z,.12,.62,.12);
    const crown=globe(terrain,"#346f4c",x,small?.55:.86,z,small?.22:.43);
    crown.scale.y=1.15;
  };
  function draw(s:GardenSnapshot) {
    clear(terrain);
    grass.update(s);
    for(let y=0;y<s.size;y++)for(let x=0;x<s.size;x++)
      box(terrain,grassTiles[(x*13+y*7+x*y)%grassTiles.length],x,-.13,y,.98,.24,.98);
    for(const tile of gardenBorder(s.size)) {
      const {x,y:z}=tile;
      const expansion=x===s.expansion.x&&z===s.expansion.y;
      box(terrain,expansion&&s.expansion.owned?grassTiles[0]:"#dadbd4",x,-.147,z,.95,.23,.95);
      if((x+z)%2!==0||(expansion&&s.expansion.owned)) continue;
      const ink=expansion?"#788575":"#a8aba2";
      box(terrain,ink,x,.012,z+.05,.245,.05,.18);
      mesh(terrain,new T.TorusGeometry(.082,.02,8,16),ink,x,.021,z-.06).rotation.x=Math.PI/2;
    }
    for(const o of s.objects){
      const {x,y:z}=o;
      if(o.id==="fruit-tree"){tree(x,z,false);continue;}
      if(o.id==="shop"&&o.footprint){
        const {width,height}=o.footprint;
        const cx=x+(width-1)/2,cz=z+(height-1)/2;
        gardenShop(terrain,box,mesh,cx,cz,width,height);
        continue;
      }
      if(o.id==="bench"){
        if(models.place("bench",terrain,x,z,.80,.50,settings.flatShading))continue;
        box(terrain,"#bb905e",x,.19,z,.75,.095,.37);
        box(terrain,"#987554",x,.41,z-.15,.75,.20,.066);
        for(const dx of [-.27,.27]) box(terrain,"#5f6048",x+dx,.14,z,.063,.29,.29);
        continue;
      }
      if(o.id==="well"){
        gardenWell(terrain,box,mesh,x,z);
      } else {
        if(o.id==="chest"&&models.place("chest",terrain,x,z,.65,.48,settings.flatShading))continue;
        box(terrain,o.id==="shop"?"#d7b78c":o.id==="chest"?"#546e7a":"#bb905e",x,.18,z,.65,.36,.52);
        if(o.id==="shop") box(terrain,"#a9684f",x,.42,z,.78,.12,.72);
      }
    }
    for(const p of s.plots){
      box(terrain,"#61422d",p.x,.02,p.y,.84,.08,.76);
      if(p.crop==="sapling"){tree(p.x,p.y,p.stage!=="mature");continue;}
      for(const offset of [-.23,0,.23]) box(terrain,"#87634a",p.x+offset,.075,p.y,.072,.032,.56);
      if(p.stage){
        const name=p.stage==="mature"?(p.crop==="blue-strawberry"?"strawberry":"turnip"):p.stage==="growing"?"growing":"seedling";
        if(models.place(name,terrain,p.x,p.y,.46,.35,settings.flatShading,.075))continue;
        globe(terrain,p.crop==="blue-strawberry"?"#729bc6":"#8ab477",p.x,.12,p.y,p.stage==="mature"?.23:p.stage==="growing"?.15:.08);}
    }
  }
  let initialFit=true;
  const resize=()=>{
    const width=Math.max(1,host.clientWidth),height=Math.max(1,host.clientHeight);
    camera.aspect=width/height;
    if(initialFit&&width>1&&height>1){
      camera.position.sub(controls.target).multiplyScalar(Math.min(2.65,Math.max(1,.92/camera.aspect))).add(controls.target);
      initialFit=false;
    }
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(settings.pixelSize>1?1:Math.min(2,window.devicePixelRatio));
    const scale=settings.pixelSize;
    renderer.setSize(Math.max(1,Math.floor(width/scale)),Math.max(1,Math.floor(height/scale)),false);
    renderer.domElement.style.width=`${width}px`;
    renderer.domElement.style.height=`${height}px`;
    renderer.domElement.style.imageRendering=settings.pixelSize>1?"pixelated":"auto";
  };
  const resizeObserver=new ResizeObserver(resize);
  resizeObserver.observe(host);resize();
  let terrainKey="",version=-1,last:Point|undefined,route:Point[]=[],started=0;
  const animate=(time:number)=>{
    if(route.length>1){
      const phase=Math.max(0,(time-started)/140);
      const i=Math.min(route.length-2,Math.floor(phase)),t=Math.min(1,phase-i);
      const a=route[i],b=route[i+1];
      nimo.position.set(a.x+(b.x-a.x)*t,.035*Math.sin(Math.PI*t),a.y+(b.y-a.y)*t);
      nimo.rotation.y=Math.atan2(b.x-a.x,b.y-a.y);
      if(phase>=route.length-1) route=[];
    }
    grass.time.value=time/1000;
    grass.walker.value.copy(nimo.position);
    controls.update();renderer.render(scene,camera);
  };
  renderer.setAnimationLoop(animate);
  return {
    setRenderSettings(next:RenderSettings){
      const previous=settings;
      settings={...next};
      if(previous.antialias!==next.antialias){
        // MSAA is a context creation option: recreate only the renderer and its controls.
        const target=controls.target.clone();
        const position=camera.position.clone();
        const replacement=new T.WebGLRenderer({antialias:next.antialias,alpha:true});
        renderer.setAnimationLoop(null);
        controls.dispose();
        renderer.domElement.replaceWith(replacement.domElement);
        renderer.dispose();renderer.forceContextLoss();
        renderer=replacement;
        controls=new OrbitControls(camera,renderer.domElement);
        controls.target.copy(target);camera.position.copy(position);
        controls.enableDamping=true;controls.minDistance=4;controls.maxDistance=40;controls.maxPolarAngle=Math.PI/2.2;
        controls.update();renderer.shadowMap.enabled=true;
        renderer.setAnimationLoop(animate);
      }
      renderer.shadowMap.type=next.hardShadows?T.BasicShadowMap:T.PCFSoftShadowMap;
      if(previous.hardShadows!==next.hardShadows||previous.antialias!==next.antialias||previous.flatShading!==next.flatShading){
        scene.traverse(object=>{if(object instanceof T.Mesh){const materials=Array.isArray(object.material)?object.material:[object.material];for(const material of materials){if(material instanceof T.MeshStandardMaterial)material.flatShading=next.flatShading;material.needsUpdate=true;}}});
      }
      resize();
    },
    update(s:GardenSnapshot) {
      latestSnapshot=s;
      const nextKey=JSON.stringify([s.expansion.owned,s.objects,s.plots]);
      if(terrainKey!==nextKey){draw(s);terrainKey=nextKey;}
      if(version===s.version) return;
      if(s.version===version+1&&last&&s.lastRoute[0]?.x===last.x&&s.lastRoute[0]?.y===last.y){
        route=s.lastRoute;started=performance.now();
      } else {route=[];nimo.position.set(s.position.x,0,s.position.y);}
      version=s.version;last=s.position;
    },
    close(){resizeObserver.disconnect();renderer.setAnimationLoop(null);controls.dispose();clear(terrain);clear(nimo);models.close();grass.close();renderer.dispose();renderer.domElement.remove();},
  };
}
