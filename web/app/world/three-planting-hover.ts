import {
  Color,DoubleSide,LinearFilter,Mesh,MeshBasicMaterial,MeshToonMaterial,OrthographicCamera,PlaneGeometry,Scene,
  ShaderMaterial,Vector2,WebGLRenderTarget,type Object3D,type WebGLRenderer,
} from "three";
import {MAP_HOVER_BLUE} from "./map-hover-color";

const HOVER_LAYER=30;

/** Instanced leaves and low beds do not have ink hulls. Outline their actual
 * projected mask, without rendering the grass or other props into the mask. */
export function makePlantingHover(){
  let target:Object3D|undefined, mask:WebGLRenderTarget|undefined;
  const members:Mesh[]=[];
  const silhouette=new MeshBasicMaterial({color:0xffffff,side:DoubleSide,toneMapped:false});
  const quadGeometry=new PlaneGeometry(2,2);
  const material=new ShaderMaterial({
    transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
    uniforms:{mask:{value:null},texel:{value:new Vector2()},ink:{value:new Color(MAP_HOVER_BLUE)}},
    vertexShader:`
      varying vec2 screenUV;
      void main() { screenUV = uv; gl_Position = vec4(position.xy,0.0,1.0); }
    `,
    fragmentShader:`
      uniform sampler2D mask;
      uniform vec2 texel;
      uniform vec3 ink;
      varying vec2 screenUV;
      void main() {
        float inner = texture2D(mask, screenUV).a;
        float outer = 0.0;
        for (int x = -1; x <= 1; x++) {
          for (int y = -1; y <= 1; y++) {
            outer = max(outer,texture2D(mask,screenUV + vec2(float(x),float(y))*texel).a);
          }
        }
        gl_FragColor = vec4(ink,max(outer-inner,0.0));
        #include <colorspace_fragment>
      }
    `,
  });
  const overlay=new Scene(), flatCamera=new OrthographicCamera();
  const quad=new Mesh(quadGeometry,material);
  quad.frustumCulled=false;
  overlay.add(quad);
  const clearColor=new Color();
  function setTarget(next:Object3D|undefined){
    if(next===target)return members.length>0;
    for(const mesh of members)mesh.layers.disable(HOVER_LAYER);
    members.length=0;
    target=next;
    next?.traverseVisible(node=>{
      // Only actual plant/bed surfaces, never an unlit selection marker.
      if(node instanceof Mesh&&node.material instanceof MeshToonMaterial){
        node.layers.enable(HOVER_LAYER);
        members.push(node);
      }
    });
    return members.length>0;
  }
  function draw(renderer:WebGLRenderer,scene:Scene,camera:OrthographicCamera,w:number,h:number){
    if(!members.length||!w||!h)return;
    const width=Math.max(1,Math.ceil(w*.75)),height=Math.max(1,Math.ceil(h*.75));
    if(!mask){
      mask=new WebGLRenderTarget(width,height,{minFilter:LinearFilter,magFilter:LinearFilter,depthBuffer:false});
      material.uniforms.mask.value=mask.texture;
    }else if(mask.width!==width||mask.height!==height)mask.setSize(width,height);
    material.uniforms.texel.value.set(1.8/w,1.8/h);
    const previous=renderer.getRenderTarget(),layerMask=camera.layers.mask,override=scene.overrideMaterial;
    const alpha=renderer.getClearAlpha(),shadows=renderer.shadowMap.enabled;
    renderer.getClearColor(clearColor);
    try{
      camera.layers.set(HOVER_LAYER);
      scene.overrideMaterial=silhouette;
      renderer.shadowMap.enabled=false;
      renderer.setRenderTarget(mask);
      renderer.setClearColor(0,0);
      renderer.clear(true,false,false);
      renderer.render(scene,camera);
    }finally{
      camera.layers.mask=layerMask;
      scene.overrideMaterial=override;
      renderer.setRenderTarget(previous);
      renderer.setClearColor(clearColor,alpha);
      renderer.shadowMap.enabled=shadows;
    }
    renderer.render(overlay,flatCamera);
  }
  return {setTarget,draw,dispose(){
    setTarget(undefined);
    mask?.dispose();
    quadGeometry.dispose();
    material.dispose();
    silhouette.dispose();
  }};
}
