import {CanvasTexture,Group,Sprite,SpriteMaterial,SRGBColorSpace} from "three";

export function makeNimoThought(){
  const object=new Group();
  const canvas=document.createElement("canvas");
  canvas.width=96;canvas.height=80;
  const pen=canvas.getContext("2d");
  if(!pen)return {object,setMode:(_active:boolean,_seated:boolean,_helmet:boolean)=>{},dispose:()=>{}};
  pen.fillStyle="#ffefcb";
  pen.strokeStyle="#554659";
  pen.lineWidth=3.1;
  pen.beginPath();
  pen.roundRect(16,7,72,43,21);
  pen.fill();pen.stroke();
  for(const [x,y,r] of [[23,59,5.6],[12,70,3.2]]){
    pen.beginPath();pen.arc(x,y,r,0,Math.PI*2);pen.fill();pen.stroke();
  }
  pen.fillStyle="#665573";
  for(const x of [37,52,67]){
    pen.beginPath();pen.arc(x,28,3.3,0,Math.PI*2);pen.fill();
  }
  const texture=new CanvasTexture(canvas);
  texture.colorSpace=SRGBColorSpace;
  const material=new SpriteMaterial({map:texture,transparent:true,depthWrite:false,depthTest:false,toneMapped:false});
  const sprite=new Sprite(material);
  sprite.scale.set(.57,.475,1);
  sprite.renderOrder=1000;
  object.add(sprite);
  object.visible=false;
  return {
    object,
    setMode(active:boolean,seated:boolean,helmet:boolean){
      object.visible=active;
      sprite.position.set(.29,(seated?.8:1.05)+(helmet?.15:0),.01);
    },
    dispose(){texture.dispose();material.dispose();},
  };
}
