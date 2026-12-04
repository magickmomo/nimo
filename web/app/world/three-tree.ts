import {
  CircleGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  RingGeometry, SphereGeometry,
} from "three";

export const PROTOTYPE_TREE_ID = "tree_005";

export function makePrototypeTree() {
  const group=new Group();
  group.name=PROTOTYPE_TREE_ID;
  group.userData.kind="prototype-tree-mesh";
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
  trunk.position.y=.52;
  group.add(trunk);
  for(const direction of [-1,1]){
    const branch=new Mesh(new CylinderGeometry(.036,.061,.53,6),bark);
    branch.position.set(direction*.15,.80,direction*.04);
    branch.rotation.z=direction*-.68;
    group.add(branch);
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
    canopy.position.set(leaf.x,leaf.y,leaf.z);
    canopy.rotation.set(.18,leaf.x*4,.11);
    canopy.scale.set(1,1.08,.92);
    group.add(canopy);
  }
  // These are a visual marker for the tree, not an inventory/stock display.
  const fruits=[
    {x:-.13,y:1.32,z:.49,r:.105,tall:1.20,lean:-.24,color:0x3384e0},
    {x:.185,y:1.73,z:.305,r:.082,tall:1.10,lean:.18,color:0x4a98ee},
    {x:.53,y:1.53,z:.035,r:.122,tall:1.13,lean:.30,color:0x3075d5},
  ];
  for (const {x,y,z,r,tall,lean,color} of fruits) {
    const material=new MeshLambertMaterial({color,transparent:true});
    const fruit=new Mesh(new SphereGeometry(r,14,10),material);
    fruit.name="decorative-blue-fruit";
    fruit.position.set(x,y,z);
    fruit.scale.set(1,tall,.94);
    fruit.rotation.z=lean;
    group.add(fruit);

    const stemLength=r*.95;
    const stem=new Mesh(new CylinderGeometry(.011,.013,stemLength,5),bark);
    stem.position.set(x-lean*.04,y+r*tall+stemLength*.25,z-.023);
    stem.rotation.set(-.34,0,lean);
    group.add(stem);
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
