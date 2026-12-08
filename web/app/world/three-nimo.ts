import {CircleGeometry, Group, Mesh, MeshBasicMaterial, type DataTexture} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {groundImportedModel, illustrateGardenProp} from "./three-illustrated-style";
import {disposeThreeShop, orderShop} from "./three-shop";

const ASSET="/models/world-005/nimo.glb";
const FRONT=Math.PI/4;

// No rig, network polling or additional animation loop. The route supplies
// the gait phase, and the renderer's existing wind frames supply idle time.
export async function loadThreeNimo(ramp:DataTexture,isDisposed:()=>boolean){
  const {scene}=await new GLTFLoader().loadAsync(ASSET);
  if(isDisposed()){disposeThreeShop(scene);return;}
  const shell=scene.getObjectByName("Shell");
  const left=scene.getObjectByName("Leg_L"),right=scene.getObjectByName("Leg_R");
  const leftArm=scene.getObjectByName("Arm_L"),rightArm=scene.getObjectByName("Arm_R");
  if(!shell||!left||!right||!leftArm||!rightArm){
    disposeThreeShop(scene);
    throw new Error("Incomplete Nimo model");
  }
  const {pivot}=groundImportedModel(scene);
  const object=new Group();
  object.add(pivot);
  illustrateGardenProp(pivot,ramp);
  const shadow=new Mesh(new CircleGeometry(.31,28),new MeshBasicMaterial({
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
  object.add(shadow,oracleGlow);
  object.visible=false;
  let walking=false;
  let stride=0,bob=0;

  const pose=(time:number,still:boolean)=>{
    const breath=!still&&!walking?Math.sin(time*2.3):0;
    const swing=still?0:stride;
    shell.scale.set(1+breath*.009,1+breath*.023,1+breath*.009);
    shell.position.y=.24+(still?0:bob)+breath*.009;
    left.rotation.x=swing;
    right.rotation.x=-swing;
    // Lift the advancing foot instead of letting its toe drag below the tile.
    left.position.y=.285+Math.abs(swing)*.15+Math.max(0,swing)*.12;
    right.position.y=.285+Math.abs(swing)*.15+Math.max(0,-swing)*.12;
    leftArm.rotation.x=-swing*.56;
    rightArm.rotation.x=swing*.56;
  };
  return {
    object,pose,
    place(x:number,z:number,mode:string,gait:number,lift:number,heading:number,glow:boolean,order:number){
      walking=mode==="walk";
      stride=gait*Math.PI/180;
      bob=lift*.017;
      object.position.set(x,0,z);
      // A slight turn into the direction of travel keeps the face readable
      // from the fixed isometric camera, even at the normal overview zoom.
      pivot.rotation.y=FRONT+(walking?heading*.51:0);
      oracleGlow.visible=glow;
      orderShop(pivot,order);
      object.visible=true;
    },
    dispose(){
      disposeThreeShop(pivot);
      shadow.geometry.dispose();
      shadow.material.dispose();
      oracleGlow.material.dispose();
    },
  };
}
