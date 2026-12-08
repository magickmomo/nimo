import {
  CircleGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  RingGeometry, SphereGeometry,
} from "three";

export const PROTOTYPE_TREE_ID = "tree_005";

const FRUIT_PALETTES={
  amber:[0xe89726,0xf4ad38,0xe28a1c],
  blue:[0x3384e0,0x4a98ee,0x3075d5],
  red:[0xd44048,0xe75657,0xc7333b],
} as const;

export type TreeFruit=keyof typeof FRUIT_PALETTES;

export function makeFruitTree(id:string,fruitKind:TreeFruit) {
  const group=new Group();
  group.name=id;
  group.userData.kind="fruit-tree-mesh";
  group.userData.fruit=fruitKind;
  const seed=[...id].reduce((sum,char)=>(Math.imul(31,sum)+char.charCodeAt(0))>>>0,0);
  // Keep the blue prototype silhouette intact; vary its neighbours subtly within one tile.
  const height=id===PROTOTYPE_TREE_ID?1:.95+(seed%9)*.0125;
  const sway=id===PROTOTYPE_TREE_ID?0:(seed%5-2)*.018;
  const place=(mesh:Mesh,x:number,y:number,z:number)=>{
    mesh.position.set(x+sway*y,y*height,z);
    mesh.scale.y*=height;
    group.add(mesh);
  };
  const earth=new MeshBasicMaterial({color:0x142d22,opacity:.31,transparent:true,depthWrite:false});
  const selection=new MeshBasicMaterial({color:0xf1d58b,transparent:true,depthWrite:false});
  const shadow=new Mesh(new CircleGeometry(.59,24),earth);
  shadow.rotation.x=-Math.PI/2;
  shadow.scale.set(1.08,.92,1);
  shadow.position.set(.04,.004,.045);
  group.add(shadow);

  const ring=new Mesh(new RingGeometry(.58,.65,32),selection);
  ring.rotation.x=-Math.PI/2;
  ring.position.y=.012;
  ring.visible=false;
  group.add(ring);

  const bark=new MeshLambertMaterial({color:0x77543a,flatShading:true,transparent:true});
  const trunk=new Mesh(new CylinderGeometry(.087,.135,1.04,7),bark);
  place(trunk,0,.52,0);
  for(const direction of [-1,1]){
    const branch=new Mesh(new CylinderGeometry(.036,.061,.53,6),bark);
    branch.rotation.z=direction*-.68;
    place(branch,direction*.15,.80,direction*.04);
  }

  const leaves=[
    {x:-.24,y:1.19,z:.09,r:.39,color:0x397654},
    {x:.265,y:1.20,z:-.12,r:.38,color:0x2f6849},
    {x:.08,y:1.08,z:.28,r:.30,color:0x3f8159},
    {x:-.08,y:1.48,z:-.015,r:.46,color:0x4f9164},
    {x:.035,y:1.64,z:-.06,r:.32,color:0x55976a},
  ];
  for(const leaf of leaves){
    const canopy=new Mesh(new IcosahedronGeometry(leaf.r,1),
      new MeshLambertMaterial({color:leaf.color,flatShading:true,transparent:true}));
    canopy.rotation.set(.18,leaf.x*4,.11);
    canopy.scale.set(1,1.08,.92);
    place(canopy,leaf.x,leaf.y,leaf.z);
  }
  // These identify the fruit variety, not the changing harvestable stock.
  const fruits=[
    {x:-.13,y:1.32,z:.49,r:.105,tall:1.20,lean:-.24},
    {x:.185,y:1.73,z:.305,r:.082,tall:1.10,lean:.18},
    {x:.53,y:1.53,z:.035,r:.122,tall:1.13,lean:.30},
  ];
  for (const [index,{x,y,z,r,tall,lean}] of fruits.entries()) {
    const material=new MeshLambertMaterial({color:FRUIT_PALETTES[fruitKind][index],transparent:true});
    const fruit=new Mesh(new SphereGeometry(r,14,10),material);
    fruit.name=`decorative-${fruitKind}-fruit`;
    fruit.scale.set(1,tall,.94);
    fruit.rotation.z=lean;
    place(fruit,x,y,z);

    const stemLength=r*.95;
    const stem=new Mesh(new CylinderGeometry(.011,.013,stemLength,5),bark);
    stem.rotation.set(-.34,0,lean);
    place(stem,x-lean*.04,y+r*tall+stemLength*.25,z-.023);
  }
  return {
    object:group,
    select(value:boolean){ring.visible=value;},
    dispose(){
      const materials=new Set<MeshBasicMaterial|MeshLambertMaterial>();
      group.traverse(node=>{
        if(node instanceof Mesh){node.geometry.dispose();materials.add(node.material);}
      });
      materials.forEach(material=>material.dispose());
    },
  };
}

export function makePrototypeTree() {
  return makeFruitTree(PROTOTYPE_TREE_ID,"blue");
}
