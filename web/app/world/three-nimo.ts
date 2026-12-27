import {nimoPoseHeading} from "./three-nimo-facing";
import {CircleGeometry, Group, Mesh, MeshBasicMaterial, type DataTexture} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {groundImportedModel, illustrateGardenProp} from "./three-illustrated-style";
import {disposeThreeShop, orderShop} from "./three-shop";
import {makeNimoSleep} from "./three-nimo-sleep";
import {makeNimoThought} from "./three-nimo-thought";
import {loadMiningHelmet} from "./three-mining-helmet";
import {BENCH_ROTATION} from "./three-garden-placement";
import {NIMO_SEATED_LEGS} from "./three-nimo-seat-pose";
import {fitOnionVisor} from "./three-nimo-visor";

const ASSET="/models/world-005/nimo.glb?v=felt-capsule-preview";
const VISOR_ASSET="/models/world-005/nimo-onion.glb?v=sprout-refine";
const FRONT=0;

// No rig, network polling or additional animation loop. The route supplies
// the gait phase, and the renderer's existing wind frames supply idle time.
export async function loadThreeNimo(ramp:DataTexture,isDisposed:()=>boolean,requestDraw:()=>void){
  const loader=new GLTFLoader();
  const [{scene},donor]=await Promise.all([
    loader.loadAsync(ASSET),loader.loadAsync(VISOR_ASSET).catch(()=>undefined),
  ]);
  if(isDisposed()){disposeThreeShop(scene);if(donor)disposeThreeShop(donor.scene);return;}
  const shell=scene.getObjectByName("Shell");
  const helmet=scene.getObjectByName("MiningHelmet");
  let leftEye=scene.getObjectByName("Eye_L"),rightEye=scene.getObjectByName("Eye_R");
  const frontLeft=scene.getObjectByName("Leg_Front_L"),frontRight=scene.getObjectByName("Leg_Front_R");
  const hindLeft=scene.getObjectByName("Leg_Hind_L"),hindRight=scene.getObjectByName("Leg_Hind_R");
  if(!shell||!helmet||!leftEye||!rightEye||!frontLeft||!frontRight||!hindLeft||!hindRight){
    disposeThreeShop(scene);
    if(donor)disposeThreeShop(donor.scene);
    throw new Error("Incomplete Nimo model");
  }
  // Diagonal legs alternate so he walks on four little feet.
  const legs=[{node:frontLeft,direction:1,seat:NIMO_SEATED_LEGS.front},{node:frontRight,direction:-1,seat:NIMO_SEATED_LEGS.front},
    {node:hindLeft,direction:-1,seat:NIMO_SEATED_LEGS.hind},{node:hindRight,direction:1,seat:NIMO_SEATED_LEGS.hind}]
    .map(leg=>({...leg,restY:leg.node.position.y}));
  const shellRestY=shell.position.y;
  // Cosmetic gear should never change the base character's ground pivot.
  helmet.removeFromParent();
  const {pivot}=groundImportedModel(scene);
  shell.add(helmet);
  helmet.visible=false;
  // Preserve the original model pivot and helmet position. Only replace its face.
  if(donor){
    const fitted=fitOnionVisor(shell,donor.scene);
    if(fitted)[leftEye,rightEye]=fitted.eyes;
    disposeThreeShop(donor.scene);
  }
  const object=new Group();
  object.add(pivot);
  illustrateGardenProp(pivot,ramp);
  const shadow=new Mesh(new CircleGeometry(.28,28),new MeshBasicMaterial({
    color:0x283b32,transparent:true,opacity:.25,depthWrite:false,
  }));
  shadow.rotation.x=-Math.PI/2;
  shadow.position.y=.018;
  shadow.scale.y=.73;
  const oracleGlow=new Mesh(shadow.geometry,new MeshBasicMaterial({
    color:0xa7fff0,transparent:true,opacity:.3,depthWrite:false,
  }));
  oracleGlow.rotation.x=-Math.PI/2;
  oracleGlow.position.y=.022;
  oracleGlow.scale.set(1.55,1.1,1);
  oracleGlow.visible=false;
  const sleep=makeNimoSleep(shell,[leftEye,rightEye]);
  const thought=makeNimoThought();
  object.add(shadow,oracleGlow,sleep.object,thought.object);
  object.visible=false;
  let walking=false,sleeping=false,seated=false,groundRest=false,wearsHelmet=false,helmetLoading=false,disposed=false;
  let mintHelmet:Group|undefined;
  let modelOrder=0;

  const showHelmet=(equipped:boolean)=>{
    wearsHelmet=equipped;
    helmet.visible=equipped&&!mintHelmet;
    if(mintHelmet){mintHelmet.visible=equipped;return;}
    if(!equipped||helmetLoading)return;
    helmetLoading=true;
    void loadMiningHelmet().then(model=>{
      if(disposed||isDisposed()){disposeThreeShop(model);return;}
      illustrateGardenProp(model,ramp);
      shell.add(model);
      orderShop(model,modelOrder);
      mintHelmet=model;
      showHelmet(wearsHelmet);
      requestDraw();
    }).catch(()=>{/* The built-in helmet stays visible if the download fails. */});
  };

  let stride=0,bob=0,lastHeading=FRONT;

  const pose=(time:number,still:boolean)=>{
    const breath=!still&&!walking?Math.sin(time*(sleeping?1.6:2.3)):0;
    const swing=still||sleeping?0:stride;
    const crouch=sleeping||groundRest ? .70 : 1;
    shell.scale.set(1+breath*.009,1+breath*.023,1+breath*.009);
    shell.position.y=shellRestY-(seated ? .26 : sleeping||groundRest ? .142 : 0)+(still||sleeping?0:bob)+breath*.009;
    for(const {node,restY,direction,seat} of legs){
      if(seated){
        node.rotation.x=seat.pitch;
        node.scale.y=seat.length;
        node.position.y=seat.hipHeight;
        continue;
      }
      const step=swing*direction;
      node.rotation.x=step;
      node.scale.y=crouch;
      node.position.y=restY*crouch+Math.abs(step)*.13+Math.max(0,step)*.12;
    }
    sleep.pose(time,still);
  };
  return {
    object,pose,
    place(x:number,z:number,mode:string,gait:number,lift:number,heading:number|undefined,glow:boolean,wearsHelmet:boolean,order:number,seatHeight=0,thinking=false,lookHeading?:number){
      walking=mode==="walk";
      groundRest=mode==="ground-rest";
      seated=mode==="bench-rest"||mode==="bench-sleep";
      sleeping=mode==="sleep"||mode==="bench-sleep";
      sleep.setMode(sleeping);
      thought.setMode(thinking&&!sleeping&&!walking,seated,wearsHelmet);
      shadow.visible=!seated;
      stride=gait*.72*Math.PI/180; // Keep the steps compact with the narrower stance.
      bob=lift*.017;
      object.position.set(x,seatHeight,z);
      if(heading!==undefined&&Number.isFinite(heading))lastHeading=heading;
      pivot.rotation.y=nimoPoseHeading(mode,lastHeading,BENCH_ROTATION,lookHeading);
      oracleGlow.visible=glow&&!sleeping;
      modelOrder=order;
      showHelmet(wearsHelmet);
      orderShop(pivot,order);
      object.visible=true;
    },
    dispose(){
      disposed=true;
      sleep.dispose();
      thought.dispose();
      disposeThreeShop(pivot);
      shadow.geometry.dispose();
      shadow.material.dispose();
      oracleGlow.material.dispose();
    },
  };
}
