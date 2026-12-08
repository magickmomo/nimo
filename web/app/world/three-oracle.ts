import {
  CircleGeometry,CylinderGeometry,ExtrudeGeometry,Group,Mesh,MeshBasicMaterial,MeshLambertMaterial,
  RingGeometry,Shape,SphereGeometry,Vector3,type BufferGeometry,type Material,
} from "three";

type XY = readonly [number,number];

/** The old watchstone’s face looks diagonally across the garden, towards the isometric camera. */
export function makeGardenOracle(){
  const object=new Group();
  object.name="ancient garden Oracle";
  const face=new Group();
  face.rotation.y=Math.PI/4;
  object.add(face);

  function mesh(geometry:BufferGeometry,material:Material,x=0,y=0,z=0){
    const part=new Mesh(geometry,material);
    part.position.set(x,y,z);
    face.add(part);
    return part;
  }
  function stone(color:number){
    return new MeshLambertMaterial({color,flatShading:true,transparent:true,depthWrite:true});
  }
  const sage=stone(0x788f82), worn=stone(0x8d9889), shade=stone(0x637872);
  const carving=stone(0x304c4c), trim=stone(0x9aa697);
  const moss=[stone(0x637a58),stone(0x7f9364)];
  const glow=new MeshBasicMaterial({color:0x80cfc2,transparent:true,depthWrite:true});
  const shimmer=new MeshBasicMaterial({color:0x82ece0,transparent:true,opacity:.22,depthWrite:false});
  const ring=new MeshBasicMaterial({color:0xf1d58b,transparent:true,depthWrite:false});
  function slab(points:readonly XY[],z:number,depth:number,bevel:number,material:Material){
    const shape=new Shape();
    points.forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));
    shape.closePath();
    return mesh(new ExtrudeGeometry(shape,{
      depth,bevelEnabled:bevel>0,bevelThickness:bevel,bevelSize:bevel,bevelSegments:1,steps:1,curveSegments:4,
    }),material,0,0,z);
  }
  function plinth(radius:number,height:number,y:number,material:Material){
    const part=mesh(new CylinderGeometry(radius*.93,radius,height,8),material,0,y,0);
    part.scale.z=.61;
    part.rotation.y=Math.PI/8;
  }
  function line(a:XY,b:XY,z:number,radius:number,material:Material){
    const delta=new Vector3(b[0]-a[0],b[1]-a[1],0);
    const part=mesh(new CylinderGeometry(radius,radius,delta.length(),6),material,
      (a[0]+b[0])/2,(a[1]+b[1])/2,z);
    part.quaternion.setFromUnitVectors(new Vector3(0,1,0),delta.normalize());
  }

  const shadow=mesh(new CircleGeometry(1,36),new MeshBasicMaterial({
    color:0x213d36,opacity:.29,transparent:true,depthWrite:false,
  }),.05,.004,.05);
  shadow.rotation.x=-Math.PI/2;
  shadow.scale.set(.91,.61,1);
  const selection=mesh(new RingGeometry(.95,1,36),ring,0,.014,0);
  selection.rotation.x=-Math.PI/2;
  selection.scale.set(.98,.64,1);
  selection.visible=false;

  plinth(.88,.16,.085,shade);
  plinth(.79,.16,.235,sage);
  slab([[-.52,.29],[-.57,.62],[-.40,2.03],[-.22,2.44],[-.05,2.63],[.09,2.54],[.27,2.60],
    [.43,2.21],[.54,1.63],[.57,.56],[.47,.31]],-.36,.62,.054,sage);
  slab([[-.69,.26],[-.75,.65],[-.72,1.71],[-.58,2.16],[-.40,2.29],[-.46,1.80],[-.50,1.17],
    [-.44,.30]],-.22,.47,.038,worn);
  slab([[.46,.28],[.49,1.06],[.44,1.84],[.53,2.24],[.66,2.01],[.73,1.55],[.75,.67],[.67,.30]],
    -.22,.46,.038,shade);

  // Dark inset behind the softly lit stone, with inset seam marks rather than a literal face.
  slab([[-.30,1.67],[-.34,2.10],[-.20,2.38],[.16,2.38],[.31,2.11],[.27,1.69]],.269,.032,.023,trim);
  slab([[-.25,1.73],[-.29,2.09],[-.17,2.32],[.135,2.32],[.267,2.09],[.22,1.75]],.303,.012,.012,carving);
  slab([[-.17,2.09],[0,2.22],[.17,2.09],[.102,1.91],[-.105,1.91]],.334,.026,.017,glow);
  slab([[-.195,2.105],[0,2.258],[.196,2.105],[.124,1.893],[-.124,1.893]],.327,.001,0,shimmer);
  for(const sign of [-1,1]){
    line([sign*.20,1.51],[sign*.12,1.35],.325,.020,glow);
    line([sign*.12,1.35],[sign*.20,1.13],.325,.020,glow);
    line([sign*.20,1.13],[sign*.16,.95],.325,.015,glow);
    line([sign*.62,1.43],[sign*.58,1.36],.292,.013,trim);
    line([sign*.58,1.36],[sign*.61,1.27],.292,.013,trim);
  }
  line([0,1.55],[0,.84],.326,.018,glow);
  line([-.37,.69],[-.29,.62],.318,.013,shade);
  line([.36,1.77],[.43,1.68],.321,.015,shade);
  for(const [x,y,z,size,variation] of [
    [-.60,.33,.29,.18,0],[.56,.33,.29,.15,1],[-.39,.33,.43,.14,1],
    [.48,.37,-.26,.15,0],[-.596,.81,.28,.084,1],[.625,1.12,.28,.076,0],
  ]){
    const patch=mesh(new SphereGeometry(size,9,5),moss[variation],x,y,z);
    patch.scale.set(1,.23,.70);
  }
  return {
    object,
    select(active:boolean){selection.visible=active;},
    setAwake(active:boolean){
      glow.color.setHex(active?0xc4fff0:0x80cfc2);
      shimmer.opacity=active?.52:.22;
    },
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
