import * as T from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
const names=["shop","bench","tree","oak","chest","turnip","seedling","growing","strawberry"] as const;
type ModelName=typeof names[number];

export function gardenModels(onReady:()=>void,onShopStatus:(status:string)=>void){
 const models=new Map<ModelName,T.Group>();
 const loader=new GLTFLoader();
 let closed=false;
 function dispose(object:T.Object3D){
  const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>();
  object.traverse(child=>{if(child instanceof T.Mesh){geometries.add(child.geometry);for(const mat of (Array.isArray(child.material)?child.material:[child.material])){materials.add(mat);for(const value of Object.values(mat))if(value instanceof T.Texture)textures.add(value);}}});
  geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
 }
 for(const name of names)loader.load("/models/world-005/"+name+".glb"+(name==="shop"?"?v=df28fff2":name==="tree"?"?v=5077d81c":""),gltf=>{
  if(closed){dispose(gltf.scene);return;}
  if(name==="shop"||name==="tree")gltf.scene.traverse(child=>{if(child instanceof T.Mesh){if(!child.geometry.getAttribute("normal"))child.geometry.computeVertexNormals();for(const mat of (Array.isArray(child.material)?child.material:[child.material]))if(mat instanceof T.MeshStandardMaterial){mat.metalness=0;mat.roughness=1;}}});
  models.set(name,gltf.scene);onReady();
 },undefined,error=>{console.error("Garden model failed:",name,error);if(name==="shop"&&!closed)onShopStatus("Shop model failed to load — showing placeholder.");});
 return {
  place(name:ModelName,parent:T.Group,x:number,z:number,width:number,height:number,flatShading:boolean,y=0){
   const source=models.get(name);if(!source)return false;
   const model=source.clone(true);
   const bounds=new T.Box3().setFromObject(model),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3());
   const scale=Math.min(width/Math.max(size.x,size.z,.001),height/Math.max(size.y,.001));
   const wrapper=new T.Group();wrapper.position.set(x,y,z);wrapper.scale.setScalar(scale);model.position.sub(new T.Vector3(center.x,bounds.min.y,center.z));wrapper.add(model);if(name==="shop")wrapper.rotation.y=-Math.PI/2;
   model.traverse(child=>{if(child instanceof T.Mesh){child.castShadow=true;child.receiveShadow=true;child.geometry=child.geometry.clone();const copy=(m:T.Material)=>{const cloned=m.clone();if(cloned instanceof T.MeshStandardMaterial){cloned.flatShading=flatShading;if(name==="strawberry")cloned.color.set("#729bc6");}return cloned;};child.material=Array.isArray(child.material)?child.material.map(copy):copy(child.material);}});
   parent.add(wrapper);if(name==="shop")onShopStatus("Custom shop loaded");return true;
  },
  close(){closed=true;models.forEach(dispose);models.clear();}
 };
}
