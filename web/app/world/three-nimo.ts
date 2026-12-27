import {DEFAULT_APPEARANCE,type CharacterAppearance} from "../../../shared/world-model/character-appearance";
import {makePebbleAppearance,PEBBLE_ASSET} from "./three-nimo-appearance";
import {addPebbleFelt} from "./three-pebble-felt";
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

const ASSET=PEBBLE_ASSET;
const FRONT=0;

// No rig, network polling or additional animation loop. The route supplies
// the gait phase, and the renderer's existing wind frames supply idle time.
export async function loadThreeNimo(ramp:DataTexture,isDisposed:()=>boolean,requestDraw:()=>void,initialAppearance:CharacterAppearance={...DEFAULT_APPEARANCE}){
  const {scene}=await new GLTFLoader().loadAsync(ASSET);
  if(isDisposed()){disposeThreeShop(scene);return;}
  const shell=scene.getObjectByName("Shell");
  const helmet=scene.getObjectByName("MiningHelmet");
  const leftEye=scene.getObjectByName("Eye_L"),rightEye=scene.getObjectByName("Eye_R");
  const frontLeft=scene.getObjectByName("Leg_Front_L"),frontRight=scene.getObjectByName("Leg_Front_R");
  const hindLeft=scene.getObjectByName("Leg_Hind_L"),hindRight=scene.getObjectByName("Leg_Hind_R");
  if(!shell||!helmet||!leftEye||!rightEye||!frontLeft||!frontRight||!hindLeft||!hindRight){
    disposeThreeShop(scene);
    throw new Error("Incomplete Nimo model");
  }
  // Diagonal legs alternate so he walks on four little feet.
  const legs=[{node:frontLeft,direction:1,seat:NIMO_SEATED_LEGS.front},{node:frontRight,direction:-1,seat:NIMO_SEATED_LEGS.front},
    {node:hindLeft,direction:-1,seat:NIMO_SEATED_LEGS.hind},{node:hindRight,direction:1,seat:NIMO_SEATED_LEGS.hind}];
  const appearance=makePebbleAppearance(scene);
  // Cosmetic gear should never change the base character's ground pivot.
  helmet.removeFromParent();
  const {pivot}=groundImportedModel(scene);
  shell.add(helmet);
  helmet.visible=false;
  const object=new Group();
  object.add(pivot);
  appearance.apply(initialAppearance);
  addPebbleFelt(shell);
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
  let mintBaseScale:import("three").Vector3|undefined,mintBasePosition:import("three").Vector3|undefined;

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
      mintHelmet=model;mintBaseScale=model.scale.clone();mintBasePosition=model.position.clone();
      appearance.fitHelmet(model,mintBaseScale,mintBasePosition);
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
    shell.position.y=appearance.restShellY()-(seated ? .26 : sleeping||groundRest ? .142 : 0)+(still||sleeping?0:bob)+breath*.009;
    for(const [index,{node,direction,seat}] of legs.entries()){
      if(seated){
        node.rotation.x=seat.pitch;
        node.scale.y=seat.length*appearance.current.legLength;
        node.position.y=seat.hipHeight*appearance.current.legLength;
        continue;
      }
      const step=swing*direction;
      node.rotation.x=step;
      node.scale.y=crouch*appearance.current.legLength;
      node.position.y=appearance.restLegY(index)*crouch+Math.abs(step)*.13+Math.max(0,step)*.12;
    }
    sleep.pose(time,still);
  };
  return {
    object,pose,
    setAppearance(next:CharacterAppearance){appearance.apply(next);if(mintHelmet&&mintBaseScale)appearance.fitHelmet(mintHelmet,mintBaseScale,mintBasePosition);requestDraw();},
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
