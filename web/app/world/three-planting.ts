import {BoxGeometry,CylinderGeometry,BufferGeometry,Color,DoubleSide,Float32BufferAttribute,Group,IcosahedronGeometry,InstancedMesh,Mesh,MeshBasicMaterial,MeshToonMaterial,Object3D,Vector3,type DataTexture,type Material} from "three";

function kit(ramp:DataTexture){
  const object=new Group();
  const geometry={box:new BoxGeometry(1,1,1),leaf:new IcosahedronGeometry(1,1),
    rounded:new IcosahedronGeometry(1,2),stem:new CylinderGeometry(1,1,1,5)};
  const colours=new Map<string,Material>();
  const material=(color:string,unlit:boolean)=>{
    const key=color+unlit;
    let m=colours.get(key);
    if(!m){m=unlit?new MeshBasicMaterial({color}):new MeshToonMaterial({gradientMap:ramp,color});colours.set(key,m);}
    return m;
  };
  function shape(parent:Group,form:keyof typeof geometry,color:string,x:number,y:number,z:number,
    a:number,b:number,c:number,ry=0,rz=0,unlit=false){
    const mesh=new Mesh<BufferGeometry,Material>(geometry[form],material(color,unlit));
    mesh.position.set(x,y,z);mesh.scale.set(a,b,c);mesh.rotation.set(0,ry,rz);
    mesh.receiveShadow=!unlit;parent.add(mesh);return mesh;
  }
  function dispose(){Object.values(geometry).forEach(g=>g.dispose());colours.forEach(m=>m.dispose());}
  return {object,shape,dispose};
}

/** Folded leaf with a light-catching central rib, not an ellipsoid. */
function shrubLeaf(){
  const geometry=new BufferGeometry();
  const positions:number[]=[], colours:number[]=[], indices:number[]=[];
  const panels=[[0,.012],[.16,.17],[.33,.225],[.52,.20],[.71,.145],[.88,.085],[1,.002]];
  for(const [z,half] of panels){
    const spine=Math.sin(z*Math.PI)*.102-z*z*.09;
    positions.push(-half,spine-half*.40,z,-.013*half,spine,z,.013*half,spine,z,half,spine-half*.48,z);
    colours.push(.68,.78,.60, .96,1,.88, .86,.95,.77, .77,.87,.69);
  }
  for(let i=0;i<panels.length-1;i++)for(let j=0;j<3;j++){
    const a=i*4+j,b=a+4;
    indices.push(a,b,a+1,a+1,b,b+1);
  }
  geometry.setAttribute("position",new Float32BufferAttribute(positions,3));
  geometry.setAttribute("color",new Float32BufferAttribute(colours,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}

export function makeGardenShrub(ramp:DataTexture,id:string){
  const k=kit(ramp),{object,shape}=k;
  const twist=id.endsWith("002")?.46:-.19;
  object.rotation.y=twist;
  const leaves=new InstancedMesh(shrubLeaf(),new MeshToonMaterial({gradientMap:ramp,vertexColors:true,side:DoubleSide}),72);
  leaves.name="shrub-leaves";leaves.castShadow=true;leaves.receiveShadow=true;object.add(leaves);
  const leaf=new Object3D(), palette=["#496f42","#5c844a","#729653","#527949","#7fa25c","#8ba568"];
  const goldenAngle=Math.PI*(3-Math.sqrt(5));
  const root=new Vector3(0,.035,0);
  const trunkAxis=new Vector3(0,1,0);
  let n=0;
  for(let i=0;i<9;i++){
    const az=i*goldenAngle+twist;
    const radius=i===0?.065:i<4?.19:.31;
    const end=new Vector3(Math.sin(az)*radius,i===0?.69:i<4?.55:.35+(i%3)*.044,Math.cos(az)*radius);
    const shoot=end.clone().sub(root);
    const mid=end.clone().add(root).multiplyScalar(.5);
    const twig=shape(object,"stem","#625a3a",mid.x,mid.y,mid.z,.022,shoot.length(),.021);
    twig.quaternion.setFromUnitVectors(trunkAxis,shoot.clone().normalize());
    for(let j=0;j<8;j++){
      const along=.29+j*.095;
      leaf.position.copy(root).addScaledVector(shoot,along);
      const yaw=az+(j%2===0?-1:1)*(.59+(j%3)*.37);
      const pitch=.08+(j%4)*.145+(i<4?.10:0);
      leaf.rotation.set(-pitch,yaw,(j%3-1)*.26,"YXZ");
      const length=(.21+(j%3)*.041)*(i===0?.87:1);
      leaf.scale.setScalar(length);
      leaf.updateMatrix();
      leaves.setMatrixAt(n,leaf.matrix);
      leaves.setColorAt(n,new Color(palette[(i+2*j)%palette.length]));
      n++;
    }
  }
  leaves.instanceMatrix.needsUpdate=true;
  if(leaves.instanceColor)leaves.instanceColor.needsUpdate=true;
  leaves.computeBoundingSphere();
  const marker=shape(object,"rounded","#ead597",0,.022,0,.49,.009,.43,0,0,true);
  marker.visible=false;
  return {object,select(value:boolean){marker.visible=value;},dispose(){
    leaves.geometry.dispose();leaves.material.dispose();leaves.dispose();k.dispose();
  }};
}

export function makeAllotmentBed(ramp:DataTexture,stage:string,crop:string,cropColour:string){
  const k=kit(ramp),{object,shape}=k;
  const damp=stage==="growing"||stage==="ready";
  const planted=stage!=="empty", ready=stage==="ready";
  shape(object,"box","#76523c",0,.067,0,.86,.134,.86);
  shape(object,"box",damp?"#71503e":"#946e4e",0,.130,0,.76,.028,.76);
  for(let i=-1;i<=1;i++){
    shape(object,"rounded",damp?"#805a46":"#ae8059",i*.215,.14,0,.104,.040,.356);
    shape(object,"rounded",damp?"#614436":"#8b6045",i*.215+.047,.153,.019,.020,.009,.276,-.022);
  }
  for(const side of [-1,1]){
    shape(object,"box","#ad815a",0,.119,.41*side,.89,.10,.075).castShadow=true;
    shape(object,"box","#a1744e",.41*side,.119,0,.075,.10,.83).castShadow=true;
    for(const end of [-1,1]){
      shape(object,"box","#ca9d6b",.41*side,.13,.41*end,.093,.20,.093);
      shape(object,"box","#c4986d",.41*side,.17,.20*end,.025,.012,.29);
    }
  }
  if(planted)for(const [x,z] of [[-.225,-.16],[.011,.16],[.219,-.13]]){
    const h=ready?.25:damp?.18:.095;
    shape(object,"stem","#638446",x,.158+h/2,z,.021,h,.018,0,.13);
    for(let i=0;i<(ready?5:3);i++){
      const t=i*2.1+x*6;
      shape(object,"leaf",i%2?"#93af59":"#6c9b50",x+Math.cos(t)*h*.34,.158+h*(.67+(i%3)*.13),z+Math.sin(t)*h*.34,h*.53,h*.10,h*.21,-t,.43);
    }
    if(ready){
      if(crop==="tomato")for(const side of [-1,1])shape(object,"rounded",cropColour,x+side*.05,.27,z,.055,.054,.053).castShadow=true;
      else shape(object,"rounded",cropColour,x,.171,z,.074,.059,.069).castShadow=true;
    }
  }
  const marker=new Group();object.add(marker);marker.visible=false;
  for(const side of [-1,1]){
    shape(marker,"box","#f2d197",0,.188,.435*side,.91,.016,.018,0,0,true);
    shape(marker,"box","#f2d197",.435*side,.188,0,.018,.016,.91,0,0,true);
  }
  return {...k,select(value:boolean){marker.visible=value;}};
}
