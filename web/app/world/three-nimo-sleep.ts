import {nimoBlink} from "./nimo-animation";
import {
  CanvasTexture,Group,Mesh,MeshBasicMaterial,QuadraticBezierCurve3,Sprite,SpriteMaterial,
  SRGBColorSpace,TubeGeometry,Vector3,type Object3D,
} from "three";

const COUNT=4;

function makeZzz(){
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=64;
  const pen=canvas.getContext("2d");
  if(!pen)return;
  pen.beginPath();
  pen.moveTo(16,20);pen.lineTo(49,20);pen.lineTo(16,49);pen.lineTo(49,49);
  pen.lineCap="round";pen.lineJoin="round";
  pen.lineWidth=13;pen.strokeStyle="#353747";pen.stroke();
  pen.lineWidth=7;pen.strokeStyle="#f5eacb";pen.stroke();
  const texture=new CanvasTexture(canvas);
  texture.colorSpace=SRGBColorSpace;
  return texture;
}

export function makeNimoSleep(shell:Object3D,eyeNodes:readonly Object3D[]){
  const lids=new Group(),zGroup=new Group();
  const crease=new QuadraticBezierCurve3(new Vector3(-.038,.005,0),new Vector3(0,-.043,0),new Vector3(.038,.005,0));
  const geometry=new TubeGeometry(crease,10,.012,6,false);
  const material=new MeshBasicMaterial({color:0xf6e5a6});
  for(const eye of eyeNodes){
    const lid=new Mesh(geometry,material);
    lid.position.copy(eye.position);
    lid.position.z+=.018;
    lids.add(lid);
  }
  shell.add(lids);
  const texture=makeZzz();
  const letters=texture?Array.from({length:COUNT},()=>{
    const letter=new Sprite(new SpriteMaterial({map:texture,color:0xffffff,transparent:true,
      depthTest:false,depthWrite:false,toneMapped:false}));
    letter.renderOrder=1000;
    zGroup.add(letter);
    return letter;
  }):[];
  lids.visible=zGroup.visible=false;
  let active=false;
  let startedAt:number|undefined;
  return {
    object:zGroup,
    setMode(sleeping:boolean){
      if(active!==sleeping)startedAt=undefined;
      active=sleeping;
      zGroup.visible=sleeping;
    },
    pose(time:number,still:boolean){
      const closed=active||nimoBlink(time,still);
      for(const [i,eye] of eyeNodes.entries()){
        eye.visible=!closed;
        const lid=lids.children[i];lid.position.copy(eye.position);lid.position.z+=.018;
        lid.scale.setScalar(eye.scale.x);
        if(eye instanceof Mesh&&"color" in eye.material)material.color.copy(eye.material.color as import("three").Color);
      }
      lids.visible=closed;
      if(!active)return;
      startedAt??=time;
      for(const [index,letter] of letters.entries()){
        const slot=(index+.5)/COUNT;
        const progress=still?slot:(slot+(time-startedAt)/4.4)%1;
        letter.position.set(.21+progress*.28,.85+progress*.69,-.12-progress*.21);
        letter.scale.setScalar(.22+progress*.105);
        letter.material.opacity=still ? .86 : Math.min(.88,.35+progress*4,(1-progress)*5);
      }
    },
    dispose(){
      lids.removeFromParent();
      material.dispose();geometry.dispose();
      letters.forEach(letter=>letter.material.dispose());
      texture?.dispose();
    },
  };
}
