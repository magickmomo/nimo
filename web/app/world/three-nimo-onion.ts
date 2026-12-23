import {Box3, CircleGeometry, Group, Mesh, MeshBasicMaterial, type DataTexture} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {groundImportedModel, illustrateGardenProp} from "./three-illustrated-style";
import {disposeThreeShop, orderShop} from "./three-shop";
import {makeNimoSleep} from "./three-nimo-sleep";
import {makeNimoThought} from "./three-nimo-thought";
import {loadMiningHelmet} from "./three-mining-helmet";
import {BENCH_ROTATION} from "./three-garden-placement";
import {nimoPoseHeading,NIMO_INITIAL_HEADING} from "./three-nimo-facing";

const ASSET="/models/world-005/nimo-onion.glb?v=sprout-refine";
const FIT=.79;

// No rig, network polling or additional animation loop. The route supplies
// the gait phase, and the renderer's existing wind frames supply idle time.
export async function loadOnionNimo(ramp:DataTexture,isDisposed:()=>boolean,requestDraw:()=>void){
  const {scene}=await new GLTFLoader().loadAsync(ASSET);
  if(isDisposed()){disposeThreeShop(scene);return;}
  const shell=scene.getObjectByName("Shell");
  const sprout=scene.getObjectByName("Sprout");
  const leftEye=scene.getObjectByName("Eye_L"),rightEye=scene.getObjectByName("Eye_R");
  const leftLeg=scene.getObjectByName("Leg_L"),rightLeg=scene.getObjectByName("Leg_R");
  const leftArm=scene.getObjectByName("Arm_L"),rightArm=scene.getObjectByName("Arm_R");
  if(!shell||!sprout||!leftEye||!rightEye||!leftLeg||!rightLeg||!leftArm||!rightArm){
    disposeThreeShop(scene);
    throw new Error("Incomplete onion Nimo model");
  }
  const legs=[{node:leftLeg,direction:1,restY:leftLeg.position.y},
    {node:rightLeg,direction:-1,restY:rightLeg.position.y}];
  const shellRestY=shell.position.y;
  scene.scale.setScalar(FIT);
  const {pivot}=groundImportedModel(scene);
  const object=new Group();
  object.add(pivot);
  illustrateGardenProp(pivot,ramp);
  // The prop-size ink hull reads as a heavy second stem on a small character.
  // Keep the leaf and stem meshes opaque and retain their own fine vein detail.
  sprout.traverse(node=>{
    if(node.userData.gardenOutline){node.visible=false;return;}
    if(node instanceof Mesh){
      for(const material of Array.isArray(node.material)?node.material:[node.material]){
        material.transparent=false;
        material.needsUpdate=true;
      }
    }
  });
  const shadow=new Mesh(new CircleGeometry(.30,28),new MeshBasicMaterial({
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
  thought.object.position.y=.25;
  object.add(shadow,oracleGlow,sleep.object,thought.object);
  object.visible=false;
  let walking=false,sleeping=false,seated=false,groundRest=false,wearsHelmet=false,helmetLoading=false,disposed=false;
  let mintHelmet:Group|undefined;
  let modelOrder=0;

  const showHelmet=(equipped:boolean)=>{
    wearsHelmet=equipped;
    sprout.visible=!equipped||!mintHelmet;
    if(mintHelmet){mintHelmet.visible=equipped;return;}
    if(!equipped||helmetLoading)return;
    helmetLoading=true;
    void loadMiningHelmet().then(model=>{
      if(disposed||isDisposed()){disposeThreeShop(model);return;}
      // The onion neck sits higher than the capsule’s helmet mount.
      const brim=new Box3().setFromObject(model,true).min.y;
      model.position.y+=1.01-brim;
      illustrateGardenProp(model,ramp);
      shell.add(model);
      orderShop(model,modelOrder);
      mintHelmet=model;
      showHelmet(wearsHelmet);
      requestDraw();
    }).catch(()=>{/* Keep the sprout visible if the cosmetic fails to load. */});
  };

  let stride=0,bob=0,lastHeading=NIMO_INITIAL_HEADING;

  const pose=(time:number,still:boolean)=>{
    const breath=!still&&!walking?Math.sin(time*(sleeping?1.6:2.3)):0;
    const swing=still||sleeping?0:stride;
    const crouch=sleeping||groundRest ? .70 : 1;
    shell.scale.set(1+breath*.009,1+breath*.023,1+breath*.009);
    shell.position.y=shellRestY-(seated ? .134 : sleeping||groundRest ? .092 : 0)+(still||sleeping?0:bob)+breath*.009;
    leftArm.rotation.x=seated?-.19:-swing*.68;
    rightArm.rotation.x=seated?-.19:swing*.68;
    sprout.rotation.z=still?0:walking?Math.sin(time*6.5)*.045:breath*.032;
    for(const {node,restY,direction} of legs){
      if(seated){
        node.rotation.x=-.95;
        node.scale.y=.78;
        node.position.y=.178; // Keep the boot soles above the bench cushion.
        continue;
      }
      const step=swing*direction;
      node.rotation.x=step;
      node.scale.y=crouch;
      node.position.y=restY*crouch+Math.abs(step)*.045+Math.max(0,step)*.055;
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
