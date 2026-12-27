import {Mesh,MeshStandardMaterial,type Object3D} from "three";

// Local coordinates keep the nap attached to the shell while walking.
// Fade out subpixel fibres at map scale to avoid shimmering on phones.
export function addPebbleFelt(shell:Object3D){
  const body=shell.getObjectByName("Outer_shell");
  if(!(body instanceof Mesh)||!(body.material instanceof MeshStandardMaterial))return;
  body.material.onBeforeCompile=shader=>{
    const varying="varying vec3 feltPoint;\n";
    shader.vertexShader=varying+shader.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\n feltPoint = position;");
    shader.fragmentShader=varying+shader.fragmentShader.replace("#include <opaque_fragment>",`
      vec3 cell = feltPoint * 360.0;
      float footprint = max(length(dFdx(cell)), length(dFdy(cell)));
      vec3 p = fract(floor(cell) * vec3(.1031,.1030,.0973));
      p += dot(p, p.yzx + 33.33);
      float grain = fract((p.x + p.y) * p.z) - .5;
      outgoingLight *= 1.0 + .105 * grain * (1.0 - smoothstep(.65, 2.4, footprint));
      #include <opaque_fragment>
    `);
  };
  body.material.customProgramCacheKey=()=>"pebble-felt-v1";
}
