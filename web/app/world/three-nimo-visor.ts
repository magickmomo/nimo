import {Group,Mesh,Vector3,type Object3D} from "three";

const PARTS=["Continuous_visor_strap","Visor_soft_dark_edge","Visor_plum_housing",
  "Raised_stitched_piping","Recessed_smoked_glass","Rear_buckle_edge",
  "Rear_buckle_piping","Rear_buckle_inset","Eye_L","Eye_R"] as const;
const FIT=new Vector3(.94,.91,.85);
const OFFSET=new Vector3(0,.465-.728*FIT.y,0);

// Reuse the actual onion visor and buckle geometry. Its belt was shaped for
// an onion, so wrap that mesh around the rounded felt body's superellipsoid.
function fitStrap(mesh:Mesh){
  const points=mesh.geometry.getAttribute("position");
  for(let i=0;i<points.count;i++){
    const x=points.getX(i),y=points.getY(i),z=points.getZ(i);
    const angle=Math.atan2(z/.982,x);
    const height=y*FIT.y+OFFSET.y;
    const section=Math.pow(Math.max(0,1-Math.pow(Math.abs((height-.389)/.375),2/.75)),.75/2);
    const c=Math.cos(angle),s=Math.sin(angle);
    // Six original rings: two tucked seams, two shoulders and two outer edges.
    const depth=Math.abs(y-.691)<.0004||Math.abs(y-.765)<.0004?-.003:
      Math.abs(y-.684)<.0004||Math.abs(y-.772)<.0004?.010:.017;
    points.setXYZ(i,.330*section*Math.sign(c)*Math.pow(Math.abs(c),.75)+depth*c,
      height,.275*section*Math.sign(s)*Math.pow(Math.abs(s),.75)+depth*s);
  }
  points.needsUpdate=true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
}

// The original face stays as a fallback if the donor asset is absent/incomplete.
export function fitOnionVisor(shell:Object3D,donor:Object3D){
  const source=PARTS.map(name=>donor.getObjectByName(name));
  if(!source.every((node):node is Mesh=>node instanceof Mesh))return;
  const originalEyes=[shell.getObjectByName("Eye_L"),shell.getObjectByName("Eye_R")];
  if(originalEyes.some(eye=>!eye))return;
  const visor=new Group();
  visor.name="Onion visor fitted to round shell";
  const eyes:Mesh[]=[];
  for(const part of source){
    const mesh=part.clone(false);
    mesh.geometry=part.geometry.clone();
    mesh.material=Array.isArray(part.material)?part.material.map(m=>m.clone()):part.material.clone();
    if(mesh.name==="Continuous_visor_strap")fitStrap(mesh);
    else {
      mesh.position.multiply(FIT).add(OFFSET);
      mesh.scale.multiply(FIT);
    }
    if(mesh.name.startsWith("Eye_"))eyes.push(mesh);
    else visor.add(mesh);
  }
  // Keep eye pivots directly under Shell for the shared blink/sleep renderer.
  for(const eye of originalEyes){eye!.visible=false;eye!.name+=" (original)";}
  for(const name of ["Face_rim","Face_inset"]){
    const original=shell.getObjectByName(name);
    if(original)original.visible=false;
  }
  shell.add(visor,...eyes);
  return {visor,eyes};
}
