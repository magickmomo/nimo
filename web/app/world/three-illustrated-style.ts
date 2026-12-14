import {MAP_HOVER_BLUE} from "./map-hover-color";
import {
  BackSide, Box3, DataTexture, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial,
  MeshToonMaterial, NearestFilter, RedFormat, UnsignedByteType, Vector3,
  type Material, type Object3D,
} from "three";

export function makeGardenToneRamp(){
  const texture=new DataTexture(new Uint8Array([70,124,182,240]),4,1,RedFormat,UnsignedByteType);
  texture.minFilter=texture.magFilter=NearestFilter;
  texture.generateMipmaps=false;
  texture.needsUpdate=true;
  return texture;
}

/** Measured in the imported root’s coordinate frame, before garden scale or rotation. */
export function groundImportedModel(model:Object3D){
  const pivot=new Group();
  pivot.add(model);
  const bounds=new Box3().setFromObject(model,true);
  const size=bounds.getSize(new Vector3());
  if(!bounds.isEmpty()){
    const center=bounds.getCenter(new Vector3());
    model.position.sub(new Vector3(center.x,bounds.min.y,center.z));
  }
  pivot.updateMatrixWorld(true);
  return {pivot,size};
}

type ShadedMaterial=MeshStandardMaterial|MeshLambertMaterial;
function isShaded(material:Material):material is ShadedMaterial {
  return material instanceof MeshStandardMaterial||material instanceof MeshLambertMaterial;
}

function matte(material:ShadedMaterial,gradientMap:DataTexture){
  const toon=new MeshToonMaterial({
    color:material.color.clone(),map:material.map,gradientMap,
    emissive:material.emissive.clone(),emissiveMap:material.emissiveMap,emissiveIntensity:material.emissiveIntensity,
    alphaMap:material.alphaMap,alphaTest:material.alphaTest,opacity:material.opacity,
    side:material.side,transparent:true,depthWrite:material.depthWrite,depthTest:material.depthTest,
    aoMap:material.aoMap,aoMapIntensity:material.aoMapIntensity,vertexColors:material.vertexColors,
    toneMapped:material.toneMapped,
  });
  toon.name=material.name;
  return toon;
}

/** Back faces form the silhouette. Keep its width in world units at any model scale. */
function makeInk(){
  const ink=new MeshBasicMaterial({color:0x34352a,side:BackSide,transparent:true,opacity:.62,depthWrite:false});
  const width={value:.026};
  ink.userData.gardenInkWidth=width;
  ink.onBeforeCompile=shader=>{
    shader.uniforms.gardenInkWidth=width;
    shader.vertexShader="uniform float gardenInkWidth;\n"+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace("#include <begin_vertex>",`
      #include <begin_vertex>
      vec3 modelScale = vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz));
      transformed += normal * gardenInkWidth / max(modelScale,vec3(0.001));
    `);
  };
  ink.customProgramCacheKey=()=>"garden-ink-hull-v2";
  return ink;
}

export function illustrateGardenProp(root:Group,ramp:DataTexture){
  if(root.userData.illustrated)return;
  root.userData.illustrated=true;
  const meshes:Mesh[]=[];
  root.traverse(node=>{if(node instanceof Mesh)meshes.push(node);});
  const replacements=new Map<ShadedMaterial,MeshToonMaterial>();
  let outlineMaterial:MeshBasicMaterial|undefined;
  function replace(m:Material){
    if(!isShaded(m))return m; // Keep lights, transparent shadows and selection marks intact.
    const saved=replacements.get(m);
    if(saved)return saved;
    const next=matte(m,ramp);
    replacements.set(m,next);
    return next;
  }
  for(const mesh of meshes){
    const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    if(!materials.some(isShaded))continue;
    mesh.material=Array.isArray(mesh.material)?mesh.material.map(replace):replace(mesh.material);
    if((mesh as Mesh & {isSkinnedMesh?:boolean}).isSkinnedMesh||mesh.morphTargetInfluences?.length||
      !materials.every(m=>isShaded(m)&&m.opacity>=1&&!m.alphaMap&&m.alphaTest===0))continue;
    mesh.geometry.computeBoundingBox();
    const size=mesh.geometry.boundingBox?.getSize(new Vector3());
    // Avoid a dark line around every rivet and thin rune; outline physical shapes.
    if(!size||Math.max(size.x,size.y,size.z)<.23||Math.min(size.x,size.y,size.z)<.02)continue;
    if(!mesh.geometry.getAttribute("normal"))mesh.geometry.computeVertexNormals();
    const outline=new Mesh(mesh.geometry,outlineMaterial??=makeInk());
    outline.name="illustrated-outline";
    outline.userData.gardenOutline=true;
    outline.castShadow=false;
    outline.receiveShadow=false;
    mesh.add(outline);
  }
  // Textures remain referenced by the new materials; disposing the old surface
  // releases its program without mutating or disposing those textures.
  replacements.forEach((_replacement,old)=>old.dispose());
}


/** Reuse the art's existing silhouette hulls. No scene pass or new geometry. */
export function setGardenPropHovered(root:Object3D,hovered:boolean){
  const inks=new Set<MeshBasicMaterial>();
  root.traverse(node=>{
    if(node instanceof Mesh&&node.userData.gardenOutline&&node.material instanceof MeshBasicMaterial)inks.add(node.material);
  });
  for(const ink of inks){
    ink.color.set(hovered?MAP_HOVER_BLUE:0x34352a);
    ink.opacity=hovered?1:.62;
    const width=ink.userData.gardenInkWidth as {value:number}|undefined;
    if(width)width.value=hovered ? .06 : .026;
  }
  return inks.size>0;
}
