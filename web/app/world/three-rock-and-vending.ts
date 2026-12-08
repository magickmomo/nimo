import {
  BoxGeometry, BufferGeometry, CircleGeometry, Color, ExtrudeGeometry,
  Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  RingGeometry, Shape, type Material,
} from "three";

function scenery(name:string,shadowX:number,shadowZ:number) {
  const object=new Group();
  object.name=name;
  const palette=new Map<number,MeshLambertMaterial>();
  function mesh(geometry:BufferGeometry,color:number,x=0,y=0,z=0){
    let material=palette.get(color);
    if(!material){
      material=new MeshLambertMaterial({color,flatShading:true,transparent:true});
      palette.set(color,material);
    }
    const part=new Mesh(geometry,material);
    part.position.set(x,y,z);
    object.add(part);
    return part;
  }
  const shadow=new Mesh(new CircleGeometry(1,20),new MeshBasicMaterial({
    color:0x26372e,transparent:true,opacity:.23,depthWrite:false,
  }));
  const selection=new Mesh(new RingGeometry(.90,1,32),new MeshBasicMaterial({
    color:0xf1d58b,transparent:true,depthWrite:false,
  }));
  for(const [part,radius,y] of [[shadow,0,.004],[selection,.055,.012]] as const){
    part.rotation.x=-Math.PI/2;
    part.scale.set(shadowX+radius,shadowZ+radius,1);
    part.position.set(0,y,0);
    object.add(part);
  }
  selection.visible=false;
  return {
    object,mesh,
    select(value:boolean){selection.visible=value;},
    dispose(){
      const materials=new Set<Material>();
      object.traverse(node=>{
        if(!(node instanceof Mesh))return;
        node.geometry.dispose();
        for(const material of Array.isArray(node.material)?node.material:[node.material])materials.add(material);
      });
      materials.forEach(material=>material.dispose());
    },
  };
}

/** A worn, rather than crystalline, profile: a flat base and offset facets higher up. */
export function makeGardenRock(id:string) {
  const model=scenery(id,.38,.32);
  const n=7;
  const seed=[...id].reduce((hash,c)=>(Math.imul(31,hash)+c.charCodeAt(0))>>>0,0);
  const high=seed%2===0;
  const ring=(level:number)=>Array.from({length:n},(_,i)=>{
    const angle=(i+(level===2?.19:0))*2*Math.PI/n+(high?.17:-.27);
    const uneven=.87+((i*11+level*5+seed)%7)*.04;
    const factor=[.83,1,.62][level]*uneven;
    const height=level===0?.012:level===1?.16+(i%3)*.045:(high?.43:.36)+(i%4)*.027;
    return [Math.cos(angle)*.36*factor+(level===2?-.05:0),height,Math.sin(angle)*.30*factor+(level===2?.025:0)];
  });
  const rings=[ring(0),ring(1),ring(2)];
  const col=new Color();
  const pos:number[]=[],colors:number[]=[];
  const facets=[0x7e8b80,0x92978b,0x697b73,0x889789,0xa5aca0,0x7a8a6c];
  function face(a:number[],b:number[],c:number[],color:number){
    pos.push(...a,...b,...c);
    col.setHex(color);
    for(let i=0;i<3;i++)colors.push(col.r,col.g,col.b);
  }
  for(let i=0;i<n;i++){
    const next=(i+1)%n;
    for(let level=0;level<2;level++){
      const lower=rings[level],upper=rings[level+1];
      face(lower[i],upper[next],lower[next],facets[(i+seed+level*2)%facets.length]);
      face(lower[i],upper[i],upper[next],facets[(i+1+seed+level*2)%facets.length]);
    }
    face([-.04,high?.495:.433,.02],rings[2][next],rings[2][i],facets[[4,1,3,4,5,3,1][i]]);
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute("position",new Float32BufferAttribute(pos,3));
  geometry.setAttribute("color",new Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  const rock=new Mesh(geometry,new MeshLambertMaterial({vertexColors:true,flatShading:true,transparent:true}));
  rock.name="weathered-stone";
  model.object.add(rock);
  return model;
}

function clippedRectangle(width:number,height:number,corner:number){
  const x=width/2,y=height/2;
  const shape=new Shape();
  shape.moveTo(-x+corner,-y);
  shape.lineTo(x-corner,-y);shape.lineTo(x,-y+corner);
  shape.lineTo(x,y-corner);shape.lineTo(x-corner,y);
  shape.lineTo(-x+corner,y);shape.lineTo(-x,y-corner);
  shape.lineTo(-x,-y+corner);shape.closePath();
  return shape;
}

/** A compact enamel machine with a display, controls and a separate collection hatch. */
export function makeGardenVending(heading=Math.PI*.15) {
  const model=scenery("garden vending machine",.42,.40);
  const {mesh}=model;
  const box=(color:number,x:number,y:number,z:number,w:number,h:number,d:number)=>
    mesh(new BoxGeometry(w,h,d),color,x,y,z);
  const panel=(color:number,x:number,y:number,z:number,w:number,h:number,d:number,c:number)=>{
    const geometry=new ExtrudeGeometry(clippedRectangle(w,h,c),{depth:d,bevelEnabled:false,steps:1});
    geometry.translate(0,0,-d/2);
    return mesh(geometry,color,x,y,z);
  };
  const trim=0x96a68f,dark=0x263e3d,glass=0x355757,brass=0xbba579;
  panel(0x4f7772,0,.675,0,.74,1.28,.60,.045).name="enamel-cabinet";
  panel(0x405e58,0,.069,0,.77,.125,.65,.025);
  panel(0x719087,0,1.264,0,.766,.115,.619,.029);
  panel(trim,0,1.139,.310,.61,.126,.034,.016).name="enamel-header";
  box(0x466557,0,1.143,.331,.152,.018,.009);
  for(const x of [-.135,.135])box(0x5c7869,x,1.143,.33,.045,.012,.008);
  panel(dark,-.080,.823,.315,.426,.445,.036,.022).name="display-frame";
  panel(trim,-.080,.823,.338,.393,.411,.016,.017);
  panel(glass,-.080,.823,.350,.365,.383,.013,.015).name="stock-display";
  const packets=[0xd8bd88,0xadbd81,0xbd827e,0xbfa97d,0x7db0a1,0xe0b992];
  for(let row=0;row<2;row++){
    const y=.745+row*.158;
    box(0x95a493,-.080,y-.053,.366,.347,.016,.014);
    for(let column=0;column<3;column++){
      const x=-.195+column*.115;
      const width=column===2?.060:.071;
      panel(packets[row*3+column],x,y,.368,width,.092,.011,.009).name="packet-silhouette";
      box(0xebe3b4,x,y+.015,.375,width-.027,.012,.003);
    }
  }
  panel(0x687a6a,.217,.820,.317,.121,.333,.037,.016).name="control-panel";
  panel(brass,.217,.924,.344,.089,.089,.018,.014);
  box(dark,.217,.924,.356,.026,.047,.009).name="coin-slot";
  panel(0x99bc97,.217,.805,.344,.064,.045,.018,.01);
  panel(0xa77b63,.217,.719,.344,.054,.036,.018,.01);
  panel(trim,0,.326,.320,.558,.196,.047,.024);
  panel(dark,0,.323,.350,.496,.150,.016,.027).name="pickup-hatch";
  box(0x4d6b62,0,.369,.363,.392,.020,.011);
  box(0x7d9988,0,.255,.360,.444,.014,.017);
  model.object.rotation.y=heading;
  return model;
}
