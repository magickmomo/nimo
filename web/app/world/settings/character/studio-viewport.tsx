"use client";
import {useEffect,useRef,useState} from "react";
import {Color,HemisphereLight,Mesh,MeshStandardMaterial,OrthographicCamera,PlaneGeometry,Scene,Vector3,WebGLRenderer} from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {GLTFExporter} from "three/addons/exporters/GLTFExporter.js";
import {makeGardenBench} from "../../three-garden-props";
import {BENCH_ROTATION} from "../../three-garden-placement";
import {makeGardenToneRamp,illustrateGardenProp} from "../../three-illustrated-style";
import {makeGardenSun} from "../../three-garden-sun";
import {loadThreeNimo} from "../../three-nimo";
import {makePebbleAppearance,PEBBLE_ASSET} from "../../three-nimo-appearance";
import {disposeThreeShop} from "../../three-shop";
import type {CharacterAppearance} from "../../../../../shared/world-model/character-appearance";
export type Pose="idle"|"walk"|"bench-rest"|"sleep"|"bench-sleep";
export type View="garden"|"front"|"side"|"rear"|"top";
const views:Record<View,[number,number,number]>={garden:[-2.8,2.28,2.8],front:[0,0,4],side:[-4,0,0],rear:[0,0,-4],top:[0,4,.001]};
export async function exportCharacter(appearance:CharacterAppearance){
  const {scene}=await new GLTFLoader().loadAsync(PEBBLE_ASSET);
  try{
    makePebbleAppearance(scene).apply(appearance);
    const data=await new GLTFExporter().parseAsync(scene,{binary:true});
    if(!(data instanceof ArrayBuffer))throw Error("Could not export GLB");
    const url=URL.createObjectURL(new Blob([data],{type:"model/gltf-binary"}));
    const link=document.createElement("a");link.href=url;link.download="nimo-character.glb";link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }finally{disposeThreeShop(scene);}
}
export default function StudioViewport({appearance,pose,view,viewRevision,helmet,compare}:{appearance:CharacterAppearance;pose:Pose;view:View;viewRevision:number;helmet:boolean;compare:boolean}){
  const host=useRef<HTMLDivElement>(null),state=useRef({appearance,pose,view,viewRevision,helmet});
  state.current={appearance,pose,view,viewRevision,helmet};
  const modelRef=useRef<Awaited<ReturnType<typeof loadThreeNimo>>>(undefined);
  const [error,setError]=useState(""),[ready,setReady]=useState(false);
  useEffect(()=>{
    const element=host.current;if(!element)return;
    let stopped=false,raf=0;let renderer:WebGLRenderer;
    try{renderer=new WebGLRenderer({antialias:true,alpha:false});}catch{setError("WebGL is unavailable on this device. Try a browser with hardware acceleration.");return;}
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));element.appendChild(renderer.domElement);
    const scene=new Scene();scene.background=new Color("#c7d5ad");
    const camera=new OrthographicCamera(-1,1,1,-1,.01,100);
    const orbit=new OrbitControls(camera,renderer.domElement);
    orbit.enableDamping=true;orbit.enablePan=false;orbit.minZoom=.55;orbit.maxZoom=3;
    const focus=new Vector3(0,.53,0);orbit.target.copy(focus);
    const setView=(v:View)=>{camera.position.copy(focus).add(new Vector3(...views[v]));camera.zoom=1;camera.updateProjectionMatrix();orbit.update();};
    setView(state.current.view);
    const sun=makeGardenSun(renderer,true);
    // Recenter the garden sun without changing direction, elevation, or intensity.
    sun.light.position.sub(sun.light.target.position);sun.light.target.position.set(0,0,0);
    scene.add(sun.light,sun.light.target,new HemisphereLight(0xfff2d3,0x526a55,1.75));
    const floor=new Mesh(new PlaneGeometry(100,100),new MeshStandardMaterial({color:0x91a66b,roughness:1}));floor.rotation.x=-Math.PI/2;floor.position.y=-.01;scene.add(floor);
    const ramp=makeGardenToneRamp();
    const bench=makeGardenBench();bench.object.rotation.y=BENCH_ROTATION;bench.object.visible=false;illustrateGardenProp(bench.object,ramp);scene.add(bench.object);
    const lost=(event:Event)=>{event.preventDefault();setError("3D context lost. Reload the page to restore the editor.");};
    renderer.domElement.addEventListener("webglcontextlost",lost);
    let previousAppearance:CharacterAppearance|undefined,previousView=state.current.viewRevision;
    const resize=()=>{const w=element.clientWidth,h=element.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);const span=1.65;camera.left=-span*w/h/2;camera.right=span*w/h/2;camera.top=span/2;camera.bottom=-span/2;camera.updateProjectionMatrix();};
    const observer=new ResizeObserver(resize);observer.observe(element);resize();
    void loadThreeNimo(ramp,()=>stopped,()=>{},state.current.appearance).then(model=>{
      if(!model)return;if(stopped){model.dispose();return;}modelRef.current=model;scene.add(model.object);setReady(true);
    }).catch(()=>{if(!stopped)setError("Unable to load the actual Pebble model.");});
    const draw=(time:number)=>{
      if(stopped)return;raf=requestAnimationFrame(draw);
      const s=state.current,model=modelRef.current;
      if(previousView!==s.viewRevision){setView(s.view);previousView=s.viewRevision;}
      if(model){
        if(previousAppearance!==s.appearance){model.setAppearance(s.appearance);previousAppearance=s.appearance;}
        const t=time/1000,walk=s.pose==="walk";
        const seat=s.pose.startsWith("bench");bench.object.visible=seat;
        model.place(0,0,s.pose,walk?Math.sin(t*8)*25:0,walk?Math.abs(Math.sin(t*8))*4:0,0,false,s.helmet,0,seat?.31:0);
        model.pose(t,false);
      }
      orbit.update();renderer.render(scene,camera);
    };raf=requestAnimationFrame(draw);
    return()=>{stopped=true;cancelAnimationFrame(raf);observer.disconnect();orbit.dispose();modelRef.current?.dispose();modelRef.current=undefined;bench.dispose();ramp.dispose();sun.dispose();floor.geometry.dispose();floor.material.dispose();renderer.domElement.removeEventListener("webglcontextlost",lost);renderer.dispose();renderer.domElement.remove();};
  },[]);
  return <div className="character-viewport" ref={host} aria-label="Interactive 3D Nimo preview">{!ready&&!error&&<div className="studio-viewport-note">Loading actual Pebble model…</div>}{error&&<div className="studio-viewport-note" role="alert">{error}</div>}{ready&&<span className="studio-view-hint">{compare?"Comparing base model":"Drag to rotate · pinch or scroll to zoom"}</span>}</div>;
}
