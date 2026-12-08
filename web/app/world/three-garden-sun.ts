import {DirectionalLight,Group,Mesh,MeshToonMaterial,PCFShadowMap,PlaneGeometry,ShadowMaterial,Vector3,type WebGLRenderer} from "three";
import {WORLD_SIZE} from "../../lib/world-map";
import {DEFAULT_SUN_ELEVATION,MIN_SUN_ELEVATION,MAX_SUN_ELEVATION} from "./garden-sun-settings";

const center=(WORLD_SIZE-1)/2;
const meadowHalf=WORLD_SIZE/2+.74;
const meadowRadius=1.6;
const sunBearing=new Vector3(-3,0,5).normalize();

export function tagSolidShadowCasters(group:Group){
  group.traverse(node=>{
    if(!(node instanceof Mesh)||node.userData.gardenOutline)return;
    const surfaces=Array.isArray(node.material)?node.material:[node.material];
    node.castShadow=surfaces.some(m=>m instanceof MeshToonMaterial);
    node.receiveShadow=node.castShadow;
  });
}

export function makeGardenSun(renderer:WebGLRenderer,compact:boolean){
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=PCFShadowMap;
  // Mostly static props need a new depth map only when geometry or the sun changes.
  renderer.shadowMap.autoUpdate=false;
  const light=new DirectionalLight(0xffedce,1.12);
  light.castShadow=true;
  light.shadow.autoUpdate=false;
  light.shadow.mapSize.setScalar(compact?1024:2048);
  light.shadow.normalBias=.025;
  light.shadow.bias=-.00015;
  light.shadow.radius=2;
  Object.assign(light.shadow.camera,{left:-13,right:13,top:13,bottom:-13,near:1,far:52});
  light.shadow.camera.updateProjectionMatrix();
  light.target.position.set(center,0,center);
  let elevation=NaN;
  function invalidate(){
    renderer.shadowMap.needsUpdate=true;
    light.shadow.needsUpdate=true;
  }
  function setElevation(value:number){
    const angle=Number.isFinite(value)?Math.max(MIN_SUN_ELEVATION,Math.min(MAX_SUN_ELEVATION,value)):DEFAULT_SUN_ELEVATION;
    if(angle===elevation)return false;
    elevation=angle;
    const radians=angle*Math.PI/180;
    light.position.set(center+sunBearing.x*Math.cos(radians)*28,Math.sin(radians)*28,center+sunBearing.z*Math.cos(radians)*28);
    invalidate();
    return true;
  }
  setElevation(DEFAULT_SUN_ELEVATION);

  const material=new ShadowMaterial({color:0x304336,opacity:.34,depthWrite:false});
  material.onBeforeCompile=shader=>{
    shader.vertexShader="varying vec2 vMeadowXZ;\n"+shader.vertexShader.replace("#include <begin_vertex>",`
      #include <begin_vertex>
      vMeadowXZ = (modelMatrix * vec4(position,1.0)).xz;
    `);
    shader.fragmentShader="varying vec2 vMeadowXZ;\n"+shader.fragmentShader.replace(
      "gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );",`
        vec2 d=abs(vMeadowXZ-vec2(${center.toFixed(2)}))-${meadowHalf.toFixed(2)}+${meadowRadius.toFixed(2)};
        float edge=length(max(d,0.0))+min(max(d.x,d.y),0.0)-${meadowRadius.toFixed(2)};
        float fade=1.0-smoothstep(-0.45,0.14,edge);
        gl_FragColor=vec4(color,opacity*(1.0-getShadowMask())*fade);
      `,
    );
  };
  material.customProgramCacheKey=()=>"rounded-meadow-shadow-v1";
  const surface=new Mesh(new PlaneGeometry(WORLD_SIZE+3,WORLD_SIZE+3),material);
  surface.position.set(center,.012,center);
  surface.rotation.x=-Math.PI/2;
  surface.receiveShadow=true;
  // After the shop paving (same ground plane), before the upright models.
  surface.renderOrder=.5;

  return {light,surface,setElevation,invalidate,dispose(){surface.geometry.dispose();material.dispose();light.shadow.dispose();light.dispose();}};
}
