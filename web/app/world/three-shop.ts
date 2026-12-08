import {
  BufferGeometry, Group, Material, Mesh, MeshBasicMaterial, Path, Shape, ShapeGeometry, Texture,
} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

import {groundImportedModel} from "./three-illustrated-style";
import {SHOP_DISPLAY_DEPTH, SHOP_DISPLAY_WIDTH, shopDisplayScale} from "./three-shop-placement";
export const SHOP_ASSET="/models/world-005/shop.glb?v=df28fff2";

export function orderShop(shop:Group,order:number){
  shop.traverse(child=>{if(child instanceof Mesh)child.renderOrder=child.userData.gardenOutline?order-.25:order;});
}

// Preserve the model's aspect ratio in the five-by-three display footprint. Match World 005's
// orientation and its diffuse treatment of the original textured material.
export async function loadThreeShop(){
  const {scene}=await new GLTFLoader().loadAsync(SHOP_ASSET);
  const {pivot:shop,size}=groundImportedModel(scene);
  shop.rotation.y=-Math.PI/2;
  shop.scale.setScalar(shopDisplayScale(size));
  scene.traverse(child=>{
    if(!(child instanceof Mesh))return;
    if(!child.geometry.getAttribute("normal"))child.geometry.computeVertexNormals();
    for(const mat of Array.isArray(child.material)?child.material:[child.material]){
      // Blend in the same painter order as the neighbouring original sprites.
      mat.transparent=true;
      mat.depthWrite=true;
    }
  });
  return shop;
}

export function disposeThreeShop(shop:Group){
  const geometries=new Set<BufferGeometry>(),materials=new Set<Material>(),textures=new Set<Texture>();
  shop.traverse(child=>{
    if(!(child instanceof Mesh))return;
    geometries.add(child.geometry);
    for(const mat of Array.isArray(child.material)?child.material:[child.material]){
      materials.add(mat);
      for(const [key,value] of Object.entries(mat))if(key!=="gradientMap"&&value instanceof Texture)textures.add(value);
    }
  });
  textures.forEach(texture=>{
    texture.dispose();
    if(typeof ImageBitmap!=="undefined"&&texture.image instanceof ImageBitmap)texture.image.close();
  });
  materials.forEach(material=>material.dispose());
  geometries.forEach(geometry=>geometry.dispose());
}


function outline(path:Path,width:number,depth:number,corner:number){
  const x=width/2,z=depth/2;
  path.moveTo(-x+corner,-z);
  path.lineTo(x-corner,-z);path.lineTo(x,-z+corner);
  path.lineTo(x,z-corner);path.lineTo(x-corner,z);
  path.lineTo(-x+corner,z);path.lineTo(-x,z-corner);
  path.lineTo(-x,-z+corner);path.closePath();
}

// A quiet sandstone footing defines the visual rectangle without rescaling
// the GLB unnaturally or claiming any additional simulation tiles.
export function makeShopFooting(){
  const shape=new Shape();
  outline(shape,SHOP_DISPLAY_WIDTH,SHOP_DISPLAY_DEPTH,.12);
  const paving=new Mesh(new ShapeGeometry(shape),new MeshBasicMaterial({
    color:0xa48e68,opacity:.48,transparent:true,depthWrite:false,
  }));
  paving.rotation.x=-Math.PI/2;
  paving.position.y=.006;
  const hole=new Path();
  outline(hole,SHOP_DISPLAY_WIDTH-.09,SHOP_DISPLAY_DEPTH-.09,.09);
  shape.holes.push(hole);
  const selection=new Mesh(new ShapeGeometry(shape),new MeshBasicMaterial({
    color:0xf1d58b,transparent:true,depthWrite:false,
  }));
  selection.rotation.x=-Math.PI/2;
  selection.position.y=.012;
  selection.visible=false;
  const object=new Group();
  object.add(paving,selection);
  return {
    object,
    select(selected:boolean){selection.visible=selected;},
    dispose(){for(const part of [paving,selection]){part.geometry.dispose();part.material.dispose();}},
  };
}
