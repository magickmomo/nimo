import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, RingGeometry, SphereGeometry, type BufferGeometry, type Material,
} from "three";

/** Scene-local meshes share their palette; keep them in the sprite painter pass. */
function prop(name:string,radiusX:number,radiusZ:number) {
  const object=new Group();
  object.name=name;
  const materials=new Map<number,MeshLambertMaterial>();
  function mesh(geometry:BufferGeometry,color:number,x:number,y:number,z:number) {
    let material=materials.get(color);
    if(!material){
      material=new MeshLambertMaterial({color,transparent:true,flatShading:true,depthWrite:true});
      materials.set(color,material);
    }
    const part=new Mesh(geometry,material);
    part.position.set(x,y,z);
    object.add(part);
    return part;
  }
  const box=(color:number,x:number,y:number,z:number,w:number,h:number,d:number)=>
    mesh(new BoxGeometry(w,h,d),color,x,y,z);
  const selection=new Mesh(new RingGeometry(.94,1,36),new MeshBasicMaterial({
    color:0xf1d58b,transparent:true,depthWrite:false,
  }));
  selection.rotation.x=-Math.PI/2;
  selection.position.y=.013;
  selection.scale.set(radiusX+.06,radiusZ+.07,1);
  selection.visible=false;
  object.add(selection);
  return {
    object,mesh,box,
    select(value:boolean){selection.visible=value;},
    dispose(){
      const used=new Set<Material>();
      object.traverse(part=>{
        if(!(part instanceof Mesh))return;
        part.geometry.dispose();
        for(const mat of Array.isArray(part.material)?part.material:[part.material])used.add(mat);
      });
      used.forEach(mat=>mat.dispose());
    },
  };
}

/** Adapt the stone-and-timber well from World 005 to the live isometric renderer. */
export function makeGardenWell() {
  const model=prop("stone garden well",.58,.53);
  const {box,mesh}=model;
  const stones=[0x9a9c8e,0xaead9d,0x838c83,0x919589,0xa4a298];
  const cylinder=(rt:number,rb:number,h:number,color:number,x:number,y:number,z:number)=>
    mesh(new CylinderGeometry(rt,rb,h,24),color,x,y,z);
  cylinder(.38,.41,.085,0x68766a,0,.048,0);
  for(let row=0;row<3;row++)for(let i=0;i<10;i++){
    const a=(i+row*.5)*Math.PI/5;
    const stone=box(stones[(i*7+row*3)%stones.length],
      Math.sin(a)*.30,.13+row*.105,Math.cos(a)*.30,.179,.095,.139);
    stone.rotation.y=a;
  }
  const lip=mesh(new RingGeometry(.235,.378,32),0xb9bbab,0,.396,0);
  lip.rotation.x=-Math.PI/2;
  cylinder(.256,.256,.024,0x72b9bc,0,.296,0);
  const ripple=mesh(new RingGeometry(.13,.145,28),0x9ed3cf,.022,.309,.02);
  ripple.rotation.x=-Math.PI/2;
  for(const side of [-1,1]){
    box(0x78583f,side*.32,.52,0,.083,.94,.083);
    box(0xc1a385,side*.32,.795,0,.093,.10,.093);
    const roof=box(side===1?0xa06449:0xb06d50,0,.984,side*.205,.87,.064,.461);
    roof.rotation.x=side*.44;
    for(let i=0;i<6;i++){
      const slat=box(i%2?0xae6c50:0x98593f,(i-2.5)*.136,1.011,side*.208,.124,.018,.459);
      slat.rotation.x=side*.44;
    }
  }
  box(0x80513b,0,1.093,0,.9,.075,.085);
  const axle=cylinder(.036,.036,.76,0x72543e,0,.73,0);
  axle.rotation.z=Math.PI/2;
  cylinder(.010,.010,.263,0xc5ac7b,0,.565,0);
  cylinder(.077,.056,.109,0xb18456,0,.385,0);
  cylinder(.076,.076,.024,0x655844,0,.432,0);
  return model;
}

/** A two-tile timber bench, centred along X, facing positive Z. Seat top is y=.31. */
export function makeGardenBench() {
  const model=prop("two-tile timber bench",1.02,.46);
  const {box,mesh}=model;
  const frame=0x674837;
  const timber=[0xa2734d,0xbb8b5e,0xab7d53];
  for(const x of [-.73,.73]){
    for(const z of [-.185,.205]){
      box(frame,x,.132,z,.104,.254,.095);
      box(0x897055,x,.031,z,.126,.05,.112);
    }
    const upright=box(frame,x,.394,-.249,.085,.629,.084);
    upright.rotation.x=-.06;
    box(0x7c583e,x,.233,.003,.126,.071,.43);
    box(0xb08053,x,.462,.027,.119,.065,.511);
    box(0x835f46,x,.381,.214,.075,.146,.073);
  }
  for(let i=0;i<3;i++)box(timber[i],0,.277,-.153+i*.154,1.84,.066,.140);
  for(let i=0;i<2;i++){
    const back=box(timber[i+1],0,.494+i*.155,-.258-i*.02,1.86,.131,.065);
    back.rotation.x=-.10;
  }
  // Small iron studs only on the front of the back slats.
  for(const x of [-.73,.73])for(let i=0;i<2;i++)
    mesh(new SphereGeometry(.024,8,6),0x6e654e,x,.493+i*.154,-.220-i*.02);
  return model;
}

/** A one-tile desk with a cream CRT, a glowing prompt and a little keyboard. */
export function makeGardenTerminal() {
  const model=prop("Terminal desk",.46,.34);
  const {box}=model;
  const dark=0x6f4a36,wood=0xad7953,top=0xc69666,cream=0xd5c49f;
  for(const x of [-.35,.35])for(const z of [-.22,.22]){
    box(dark,x,.215,z,.075,.43,.075);
    box(wood,x,.043,z,.093,.075,.09);
  }
  box(wood,0,.426,0,.82,.085,.54);
  for(let i=0;i<3;i++)box(i===1?0xd3a576:top,0,.486,-.18+i*.18,.92,.056,.176);
  box(dark,.125,.548,-.065,.28,.06,.24);
  box(cream,.125,.724,-.072,.39,.314,.24);
  box(0xb3a483,.125,.724,.052,.342,.267,.022);
  const face=box(0x264f3d,.125,.734,.067,.268,.194,.016);
  face.material.emissive.setHex(0x285b3f);
  face.material.emissiveIntensity=.48;
  const markA=box(0xb9e7a3,.057,.752,.078,.044,.009,.007);
  const markB=box(0xb9e7a3,.057,.723,.078,.044,.009,.007);
  markA.rotation.z=-.65;markB.rotation.z=.65;
  box(0xb9e7a3,.125,.702,.078,.052,.009,.007);
  box(0xc6b897,-.055,.535,.172,.35,.038,.144);
  for(let i=0;i<5;i++)for(const j of [0,1])
    box(0xeee0c1,-.184+i*.062,.559,.144+j*.051,.046,.012,.032);
  box(0x8b9b70,.269,.635,.068,.024,.014,.008);
  return model;
}
