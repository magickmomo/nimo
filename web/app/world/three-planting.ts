import {BoxGeometry,CylinderGeometry,Group,IcosahedronGeometry,Mesh,MeshBasicMaterial,MeshToonMaterial, type BufferGeometry,type DataTexture,type Material} from "three";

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

export function makeGardenShrub(ramp:DataTexture,id:string){
  const k=kit(ramp),{object,shape}=k;
  const twist=id.endsWith("002")?.46:-.19;
  object.rotation.y=twist;
  shape(object,"stem","#63513c",0,.14,0,.105,.24,.09).castShadow=true;
  const foliage=[[-.19,.34,.07,.24,.28,.27],[.18,.40,-.06,.26,.31,.27],[-.06,.52,-.11,.28,.32,.28],
    [.03,.33,.20,.24,.26,.235],[.23,.28,.15,.17,.2,.18],[-.22,.26,-.14,.18,.22,.19]];
  const colours=["#52794a","#62874f","#719657","#608750","#79965a","#52784b"];
  foliage.forEach(([x,y,z,a,b,c],i)=>{
    const lobe=shape(object,"rounded",colours[i],x,y,z,a,b,c,i*.79,(i%3-1)*.22);lobe.castShadow=true;
  });
  // Small pairs of leaves catch the light on the faces, rather than dotting the whole crown.
  [[-.27,.55,.23],[.06,.63,.14],[.23,.52,.12],[-.12,.42,.36],[.13,.33,.37],[-.23,.72,-.03]].forEach(([x,y,z],i)=>{
    shape(object,"leaf",i%2?"#89a962":"#a0b874",x-.034,y,z,.061,.022,.036,-i*.61,.48);
    shape(object,"leaf","#799b5d",x+.043,y+.027,z-.024,.063,.023,.034,i*.94,-.5);
  });
  const marker=shape(object,"rounded","#ead597",0,.022,0,.49,.009,.43,0,0,true);
  marker.visible=false;
  return {...k,select(value:boolean){marker.visible=value;}};
}

const blossomSpots=[[-.22,.10,.41],[.045,-.21,.57],[.26,.11,.44],[-.21,-.2,.36],[.04,.25,.34]];
const petalColours=["#fae8cc","#dda3b5","#c9b0e3","#f4c876","#eee5ae"];
export function makeGardenFlowers(ramp:DataTexture,id:string,blooms:number){
  const k=kit(ramp),{object,shape}=k;
  const seed=Number(id.slice(-2))||0;
  object.rotation.y=seed*1.17;
  // Retain the stems after picking; the number of open heads is the actual game count.
  const count=Math.min(blossomSpots.length,Math.max(0,Math.floor(blooms)||0));
  blossomSpots.slice(0,Math.max(3,count)).forEach(([x,z,height],i)=>{
    const flowering=i<count, h=flowering?height:height*.27;
    shape(object,"stem","#608748",x,h/2,z,.016,h,.016,0,-.085);
    shape(object,"leaf","#74985a",x-.05,h*.52,z,.078,.017,.035,i*.8,-.30);
    shape(object,"leaf","#93af69",x+.043,h*.34,z+.01,.065,.017,.027,-i*.72,.33);
    if(!flowering)return;
    const head=new Group();head.position.set(x+.025,h,z);head.rotation.set(.33+i*.14,seed*.4,(i%2?.27:-.34));object.add(head);
    for(let j=0;j<5;j++){
      const t=j*Math.PI*2/5;
      shape(head,"rounded",petalColours[(i+seed)%petalColours.length],Math.cos(t)*.078,0,Math.sin(t)*.078,.066,.024,.043,-t);
    }
    shape(head,"rounded","#e5ac44",0,.017,0,.055,.034,.055).castShadow=true;
  });
  return k;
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
