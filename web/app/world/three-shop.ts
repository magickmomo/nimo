import {
  Box3, BufferGeometry, Group, Material, Mesh, MeshStandardMaterial, Texture, Vector3,
} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

import {SHOP_DISPLAY_HEIGHT, SHOP_DISPLAY_WIDTH} from "./three-shop-placement";
export const SHOP_ASSET="/models/world-005/shop.glb?v=df28fff2";

export function orderShop(shop:Group,order:number){
  shop.traverse(child=>{if(child instanceof Mesh)child.renderOrder=order;});
}

// Preserve the model's aspect ratio in the two-by-two display footprint. Match World 005's
// orientation and its diffuse treatment of the original textured material.
export async function loadThreeShop(){
  const {scene}=await new GLTFLoader().loadAsync(SHOP_ASSET);
  const bounds=new Box3().setFromObject(scene);
  const size=bounds.getSize(new Vector3());
  const center=bounds.getCenter(new Vector3());
  const shop=new Group();
  scene.position.sub(new Vector3(center.x,bounds.min.y,center.z));
  shop.add(scene);
  shop.rotation.y=-Math.PI/2;
  shop.scale.setScalar(Math.min(SHOP_DISPLAY_WIDTH/Math.max(size.x,size.z,.001),SHOP_DISPLAY_HEIGHT/Math.max(size.y,.001)));
  scene.traverse(child=>{
    if(!(child instanceof Mesh))return;
    if(!child.geometry.getAttribute("normal"))child.geometry.computeVertexNormals();
    for(const mat of Array.isArray(child.material)?child.material:[child.material]){
      // Blend in the same painter order as the neighbouring original sprites.
      mat.transparent=true;
      mat.depthWrite=true;
      if(mat instanceof MeshStandardMaterial){mat.metalness=0;mat.roughness=1;}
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
      for(const value of Object.values(mat))if(value instanceof Texture)textures.add(value);
    }
  });
  textures.forEach(texture=>{
    texture.dispose();
    if(typeof ImageBitmap!=="undefined"&&texture.image instanceof ImageBitmap)texture.image.close();
  });
  materials.forEach(material=>material.dispose());
  geometries.forEach(geometry=>geometry.dispose());
}
