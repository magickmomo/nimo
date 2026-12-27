import {BufferAttribute,Mesh,MeshStandardMaterial,Vector3,type Object3D} from "three";
import {DEFAULT_APPEARANCE,type CharacterAppearance,type ColorKey} from "../../../shared/world-model/character-appearance";
export const PEBBLE_ASSET="/models/world-005/nimo-pebble.glb?v=pebble-v5";

// Deform the authored GLB itself, always from immutable base coordinates.
// Never scale the animation root or change a node name, rig, or topology.
export function makePebbleAppearance(scene:Object3D){
  const get=(name:string)=>{const node=scene.getObjectByName(name);if(!node)throw Error("Missing Pebble node: "+name);return node;};
  const shell=get("Shell"),outer=get("Outer_shell") as Mesh,
    face=[get("Face_rim") as Mesh,get("Face_inset") as Mesh],
    eyes=[get("Eye_L"),get("Eye_R")],helmet=get("MiningHelmet");
  const shellY=shell.position.y;
  const legs=["Leg_Front_L","Leg_Front_R","Leg_Hind_L","Leg_Hind_R"].map(name=>get(name));
  const positions=legs.map(n=>n.position.clone()),eyePositions=eyes.map(n=>n.position.clone()),eyeScales=eyes.map(n=>n.scale.clone());
  const meshes=[outer,...face].map(mesh=>{
    // GLB export has split normals; preserve original normals for exact reset.
    const position=mesh.geometry.getAttribute("position") as BufferAttribute;
    const normal=mesh.geometry.getAttribute("normal") as BufferAttribute;
    return {mesh,position,original:position.clone(),normal,originalNormal:normal.clone()};
  });
  const palette=new Map<MeshStandardMaterial,{key:ColorKey;strength:number}>();
  const cloned=new Map<MeshStandardMaterial,MeshStandardMaterial>();
  const material=(node:Object3D,key:ColorKey)=>{
    if(!(node instanceof Mesh)||!(node.material instanceof MeshStandardMaterial))return;
    const source=node.material;
    let m=cloned.get(source);if(!m){m=source.clone();cloned.set(source,m);}
    node.material=m;palette.set(m,{key,strength:source.emissiveIntensity});
  };
  material(outer,"shell");material(face[0],"rim");material(face[1],"visor");
  eyes.forEach(eye=>material(eye,"eyes"));
  legs.forEach((leg,i)=>leg.traverse(n=>material(n,i<2?"legs":"hindLegs")));
  const used=new Set<unknown>();scene.traverse(n=>{if(n instanceof Mesh)used.add(n.material);});
  for(const m of cloned.keys())if(!used.has(m))m.dispose();
  const helmetScale=helmet.scale.clone();
  let current={...DEFAULT_APPEARANCE};
  const facePoint=(p:Vector3,a:CharacterAppearance)=>new Vector3(
    p.x*a.width*a.visorWidth,
    .389+( .491-.389)*a.height+(p.y-.491)*a.height*a.visorHeight,
    p.z*a.depth+(p.z-.20)*(a.visorDepth-1)
  );
  const fitHelmet=(node:Object3D,baseScale:Vector3,basePosition?:Vector3)=>{
    node.scale.set(baseScale.x*current.width,baseScale.y*current.height,baseScale.z*current.depth);
    if(basePosition)node.position.set(basePosition.x*current.width,.389+(basePosition.y-.389)*current.height,basePosition.z*current.depth);
  };
  function apply(a:CharacterAppearance){
    current={...a};
    const bodyChanged=a.width!==1||a.height!==1||a.depth!==1||a.crownTaper!==0||a.rearCurvature!==0;
    const faceChanged=a.width!==1||a.height!==1||a.depth!==1||a.visorWidth!==1||a.visorHeight!==1||a.visorDepth!==1;
    for(const [index,data] of meshes.entries()){
      const {mesh,position,original,normal,originalNormal}=data;
      const changed=index===0?bodyChanged:faceChanged;
      const v=new Vector3();
      for(let i=0;i<position.count;i++){
        v.fromBufferAttribute(original,i);
        if(changed&&index===0){
          const upper=Math.max(0,v.y/.375);
          v.x*=a.width*(1-a.crownTaper*upper);
          v.z=v.z*a.depth-Math.pow(Math.max(0,-v.z/.397),2)*a.rearCurvature;
          v.y*=a.height;
        }else if(changed)v.copy(facePoint(v,a));
        position.setXYZ(i,v.x,v.y,v.z);
      }
      position.needsUpdate=true;
      if(changed)mesh.geometry.computeVertexNormals();
      else {normal.copy(originalNormal);normal.needsUpdate=true;}
      mesh.geometry.computeBoundingBox();mesh.geometry.computeBoundingSphere();
    }
    eyes.forEach((eye,i)=>{
      eye.position.copy(facePoint(eyePositions[i],a));
      eye.position.x*=a.eyeSpacing;
      eye.position.y+=a.eyeHeight;
      // Eyes stay on the bowed panel as they move laterally.
      eye.position.z-=.030*((eye.position.x/(.231*a.width*a.visorWidth))**2-(eyePositions[i].x/.231)**2)*a.depth;
      eye.scale.copy(eyeScales[i]).multiplyScalar(a.eyeSize);
    });
    legs.forEach((leg,i)=>{
      leg.position.copy(positions[i]);leg.position.x*=a.legSpacing;
      leg.position.y*=a.legLength;leg.scale.set(a.legThickness,a.legLength,a.legThickness);
    });
    shell.position.y=shellY+positions[0].y*(a.legLength-1)+.375*(a.height-1);
    // Preserve helmet geometry, transform its attachment with the shell.
    fitHelmet(helmet,helmetScale);helmet.position.y=.389*(1-a.height);
    for(const [m,{key,strength}] of palette){
      m.color.set(a[key]);m.emissive.set(a[key]);m.emissiveIntensity=strength;
      // glTF encodes emission as a premultiplied factor; preserve its exact ratio.
      const originalStrength=key==="shell"?.51:key==="eyes"?.62:key==="rim"?.25:key==="visor"?.22:key==="legs"?.24:.20;
      m.emissive.multiplyScalar(originalStrength);m.roughness=a.roughness;
    }
    return current;
  }
  return {apply,get current(){return current;},fitHelmet,restShellY:()=>shellY+positions[0].y*(current.legLength-1)+.375*(current.height-1),
    restLegY:(index:number)=>positions[index].y*current.legLength};
}
