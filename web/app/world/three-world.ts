import {fetchActiveAppearance} from "../../lib/character-appearance-client";
import {
  CanvasTexture, Group, HemisphereLight, LinearFilter, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry,
  Scene, Sprite, SpriteMaterial, SRGBColorSpace, WebGLRenderer,
} from "three";
import {fitMapView, isometricCamera, type MapProjection} from "./three-world-projection";
import {DEFAULT_SUN_ELEVATION,makeGardenSun,tagSolidShadowCasters} from "./three-garden-sun";
import {illustrateGardenProp,makeGardenToneRamp,setGardenPropHovered} from "./three-illustrated-style";
import {makeFruitTree} from "./three-tree";
import {TERMINAL_ID} from "../../../shared/world-model/terminal";
import {makeGardenWell,makeGardenBench,makeGardenTerminal} from "./three-garden-props";
import {makeGardenOracle} from "./three-oracle";
import {makeGardenRock,makeGardenVending} from "./three-rock-and-vending";
import {WORLD_OBJECTS} from "../../lib/world-map";
import {BENCH_ID,BENCH_ROTATION,ORACLE_ID,VENDING_ID,WELL_ID,benchCenter,benchDisplayPoint,facingAngle,oracleDisplayCenter} from "./three-garden-placement";
import {disposeThreeShop, loadThreeShop, makeShopFooting, orderShop} from "./three-shop";
import {shopDisplayCenter, SHOP_ID} from "./three-shop-placement";
import {loadThreeNimo} from "./three-nimo";
import {makeGardenShrub,makeAllotmentBed} from "./three-planting";
import {makePlantingHover} from "./three-planting-hover";
import {ALLOTMENT_CROPS,isAllotmentCrop} from "../../../shared/world-model/allotment-crops";
import {lockedTerrainPalette} from "./locked-terrain";
import {makeLiveGrass,makeLockedGrass} from "./three-live-grass";
import {meadowBackdrop,MEADOW_TEXTURE_BLEED} from "./three-meadow-edge";

type Status = "loading" | "ready" | "fallback";
type Bounds = {x:number;y:number;width:number;height:number};
type Layer = {key:string; generation:number; texture?:CanvasTexture; pending:boolean};
type Asset = Layer & {object:Sprite};
type Furnishing={object:Group;select(value:boolean):void;dispose():void};

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

// Reuse the exact original art. CSS-only accents get a stable pose on the texture.
const spriteStyles = `
.nimo-oracle-ground-glow{opacity:.18}
.nimo-oracle-character-halo{opacity:.85}
.nimo-oracle-glow{opacity:.9}
.nimo-oracle-awakened .nimo-oracle-glow{filter:drop-shadow(0 0 6px #b1ffed)}
.nimo-character-sleeping{transform:translateY(5px)}
`;

async function rasterize(svg: string, bounds: Bounds) {
  const ratio = Math.min(2, 2048 / Math.max(bounds.width,bounds.height));
  const width = Math.max(1,Math.ceil(bounds.width*ratio));
  const height = Math.max(1,Math.ceil(bounds.height*ratio));
  const {x,y} = bounds;
  const image = new Image();
  const url = URL.createObjectURL(new Blob([
    `<svg xmlns="${SVG_NAMESPACE}" width="${width}" height="${height}" viewBox="${x} ${y} ${bounds.width} ${bounds.height}">`,
    `<style>${spriteStyles}</style>${svg}</svg>`,
  ], {type:"image/svg+xml;charset=utf-8"}));
  try {
    await new Promise<void>((resolve,reject) => {
      image.onload = ()=>resolve();
      image.onerror = ()=>reject(new Error("Could not load world artwork"));
      image.src = url;
    });
    const canvas=document.createElement("canvas");
    canvas.width=width;
    canvas.height=height;
    const context=canvas.getContext("2d");
    if (!context) throw new Error("Could not rasterize world artwork");
    context.drawImage(image,0,0,width,height);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter=LinearFilter;
    texture.magFilter=LinearFilter;
    texture.generateMipmaps=false;
    return texture;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** UI-only bridge. SVG supplies the original art and accessible hit targets;
 * Three owns the visual frame, real world-space anchors and the camera. */
export function mountThreeWorld(host:HTMLDivElement, svg:SVGSVGElement, map:MapProjection, onState:(status:Status)=>void) {
  const renderer=new WebGLRenderer({alpha:true,antialias:true,powerPreference:"low-power"});
  renderer.setClearColor(0,0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
  renderer.autoClear=false;
  const canvas=renderer.domElement;
  canvas.dataset.renderer="three";
  canvas.dataset.sceneStyle="illustrated";
  canvas.dataset.sunElevation=String(DEFAULT_SUN_ELEVATION);
  canvas.setAttribute("aria-hidden","true");
  host.appendChild(canvas);
  const backdrop=new Scene(), scene=new Scene();
  const compact=window.matchMedia("(max-width: 700px)").matches;
  const reducedMotion=window.matchMedia("(prefers-reduced-motion: reduce)");
  const grass=makeLiveGrass(compact);
  const lockedGrass=makeLockedGrass(compact,map);
  scene.add(grass.layer,lockedGrass.object);
  const sun=makeGardenSun(renderer,compact);
  scene.add(sun.light,sun.light.target,sun.surface);
  let inView=true;
  let lastWindFrame=0;
  const toneRamp=makeGardenToneRamp();
  const plantingHover=makePlantingHover();
  const planting=new Map<string,{key:string;model:{object:Group;dispose():void;select?(value:boolean):void}}>();
  canvas.dataset.plantingPreview="three";
  const trees=new Map<string,{fruit:string;model:ReturnType<typeof makeFruitTree>}>();
  const well=makeGardenWell(),bench=makeGardenBench(),terminal=makeGardenTerminal();
  bench.object.rotation.y=BENCH_ROTATION;
  const shopAnchor=WORLD_OBJECTS.find(o=>o.id===SHOP_ID);
  const vendingAnchor=WORLD_OBJECTS.find(o=>o.id===VENDING_ID);
  const shopHeading=shopAnchor&&vendingAnchor
    ? facingAngle({x:vendingAnchor.x,z:vendingAnchor.y},shopDisplayCenter(shopAnchor.x,shopAnchor.y))
    : Math.PI/2;
  const oracle=makeGardenOracle(shopHeading),vending=makeGardenVending(shopHeading);
  const rocks=WORLD_OBJECTS.filter(o=>o.kind==="rock").map(o=>[o.id,makeGardenRock(o.id)] as const);
  const furnishings=new Map<string,Furnishing>([[WELL_ID,well],[BENCH_ID,bench],[TERMINAL_ID,terminal],[ORACLE_ID,oracle],[VENDING_ID,vending],...rocks]);
  furnishings.forEach(({object})=>{illustrateGardenProp(object,toneRamp);tagSolidShadowCasters(object);object.visible=false;scene.add(object);});
  const shopFooting=makeShopFooting();
  shopFooting.object.visible=false;
  scene.add(shopFooting.object);
  scene.add(new HemisphereLight(0xfff2d3,0x526a55,1.75));
  const backdropCamera=new OrthographicCamera(-1,1,1,-1,.1,100);
  backdropCamera.position.z=10;
  const camera=new OrthographicCamera(-1,1,1,-1,.1,160);
  const bleed=MEADOW_TEXTURE_BLEED;
  const floorBounds={x:-bleed,y:-bleed,width:map.width+2*bleed,height:map.height+2*bleed};
  const backdropMarkup=meadowBackdrop(map);
  const groundMesh=new Mesh(new PlaneGeometry(floorBounds.width,floorBounds.height),new MeshBasicMaterial({
    transparent:true, depthWrite:false, toneMapped:false,
  }));
  groundMesh.position.set(map.width/2,-map.height/2,0);
  groundMesh.visible=false;
  backdrop.add(groundMesh);

  const entities=new Map<string,Asset>();
  const ground:Layer={key:"",generation:0,pending:false};
  let ready=false, stopped=false, failed=false, raf=0, w=0, h=0;

  function fail() {
    if (stopped || failed) return;
    failed=true;
    cancelAnimationFrame(raf);
    onState("fallback");
  }
  canvas.addEventListener("webglcontextlost",fail);
  // The original sprite renders immediately and remains if the GLB fails.
  let shop:Group|undefined;
  canvas.dataset.shopModel="sprite";
  void loadThreeShop().then(model=>{
    if(stopped||failed){disposeThreeShop(model);return;}
    shop=model;
    illustrateGardenProp(shop,toneRamp);
    tagSolidShadowCasters(shop);
    sun.invalidate();
    shop.visible=false;
    scene.add(shop);
    canvas.dataset.shopModel="model";
    sync();
  }).catch(()=>{if(!stopped&&!failed)canvas.dataset.shopModel="fallback";});

  let hovered:Group|undefined,hoveredId:string|null=null;
  function hoverObject(id:string|null){
    hoveredId=id;
    const candidate=id?(id===SHOP_ID?shop:
      furnishings.get(id)?.object??trees.get(id)?.model.object??planting.get(id)?.model.object):undefined;
    const target=candidate?.visible?candidate:undefined;
    if(target===hovered)return Boolean(hovered);
    if(hovered)setGardenPropHovered(hovered,false);
    const plantingTarget=id&&planting.get(id)?.model.object===target?target:undefined;
    const hasPlantMask=plantingHover.setTarget(plantingTarget);
    hovered=target&&(hasPlantMask||setGardenPropHovered(target,true))?target:undefined;
    if(hasPlantMask)canvas.dataset.hoverOutline="plant-mask";
    else delete canvas.dataset.hoverOutline;
    if(hovered&&id)canvas.dataset.hoveredProp=id;
    else delete canvas.dataset.hoveredProp;
    queueDraw();
    return Boolean(hovered);
  }

  let nimo:Awaited<ReturnType<typeof loadThreeNimo>>;
  let appearanceRequest:AbortController|undefined,lastAppearance="";
  function updateAppearance(){
    if(stopped||failed||!nimo||document.visibilityState!=="visible")return;
    appearanceRequest?.abort();
    const request=new AbortController();appearanceRequest=request;
    void fetchActiveAppearance(request.signal).then(appearance=>{
      if(request.signal.aborted||stopped||failed||!nimo)return;
      const key=JSON.stringify(appearance);if(key!==lastAppearance){nimo.setAppearance(appearance);lastAppearance=key;queueDraw();}
    }).catch(()=>{/* keep the last good character on transient failure */});
  }
  const appearanceTimer=window.setInterval(updateAppearance,30_000);
  window.addEventListener("storage",updateAppearance);
  window.addEventListener("nimo:appearance",updateAppearance);
  document.addEventListener("visibilitychange",updateAppearance);
  canvas.dataset.nimoModel="sprite";
  void loadThreeNimo(toneRamp,()=>stopped||failed,queueDraw).then(model=>{
    if(!model)return;
    if(stopped||failed){model.dispose();return;}
    nimo=model;
    scene.add(model.object);
    updateAppearance();
    canvas.dataset.nimoModel="ready";
    sync();
  }).catch(()=>{if(!stopped&&!failed)canvas.dataset.nimoModel="fallback";});

  function draw(timestamp:number) {
    if (stopped || failed || !w || !h) return;
    try {
      nimo?.pose(timestamp/1000,reducedMotion.matches);
      renderer.clear();
      renderer.render(backdrop,backdropCamera);
      renderer.clearDepth();
      renderer.render(scene,camera);
      plantingHover.draw(renderer,scene,camera,w,h);
      if (!ready && ground.texture && [...entities.values()].every(asset=>asset.texture)) {
        ready=true;
        onState("ready");
      }
    } catch { fail(); }
  }
  function animate(timestamp:number) {
    raf=0;
    if(stopped||failed||!inView||document.hidden)return;
    // Preserve event-driven redraws, but pace wind at 20 fps desktop/15 mobile.
    const windDue=ready&&!reducedMotion.matches&&timestamp-lastWindFrame>=(compact?66:49);
    if(windDue){grass.layer.update(timestamp/1000);lockedGrass.update(timestamp/1000);lastWindFrame=timestamp;}
    if(windDue||invalidated){invalidated=false;draw(timestamp);}
    if(ready&&!reducedMotion.matches&&!failed)raf=requestAnimationFrame(animate);
  }
  let invalidated=false;
  function queueDraw() {
    invalidated=true;
    if (stopped || failed || raf || !inView || document.hidden) return;
    raf=requestAnimationFrame(animate);
  }
  const visibility=new IntersectionObserver(([entry])=>{
    if(!entry)return;
    inView=entry.isIntersecting;
    if(inView)queueDraw();
  });
  visibility.observe(host);
  document.addEventListener("visibilitychange",queueDraw);
  reducedMotion.addEventListener("change",queueDraw);

  function updateLayer(layer:Layer,key:string,art:()=>string,bounds:Bounds,apply:(texture:CanvasTexture)=>void) {
    if (layer.key===key) return;
    layer.key=key;
    const generation=++layer.generation;
    layer.pending=true;
    void rasterize(art(),bounds).then(texture=>{
      if (stopped || failed || generation!==layer.generation) {texture.dispose();return;}
      const previous=layer.texture;
      layer.texture=texture;
      layer.pending=false;
      apply(texture);
      previous?.dispose();
      queueDraw();
    }).catch(()=>{if(generation===layer.generation)fail();});
  }

  function sync() {
    if (stopped || failed) return;
    try {
      const rect=svg.getBoundingClientRect(), parent=host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const width=rect.width,height=rect.height;
      canvas.style.left=(rect.left-parent.left)+"px";
      canvas.style.top=(rect.top-parent.top)+"px";
      if (width!==w || height!==h) {
        w=width;h=height;
        renderer.setSize(w,h,false);
        canvas.style.width=w+"px";
        canvas.style.height=h+"px";
      }
      const box=svg.viewBox.baseVal;
      if (!box.width || !box.height) return;
      const view=fitMapView(box,w,h);
      lockedGrass.setPalette(lockedTerrainPalette(svg.dataset.lockedPalette));
      lockedGrass.setView(view);
      canvas.dataset.lockedPalette=lockedTerrainPalette(svg.dataset.lockedPalette);
      canvas.dataset.lockedGrassBlades=String(lockedGrass.bladeCount);
      const {x,z,elevation,mapPixelsPerWorldUnit:scale}=isometricCamera(map,view.x,view.y);
      backdropCamera.left=view.x-view.width/2;
      backdropCamera.right=view.x+view.width/2;
      backdropCamera.top=-view.y+view.height/2;
      backdropCamera.bottom=-view.y-view.height/2;
      backdropCamera.updateProjectionMatrix();

      camera.left=-view.width/2/scale;
      camera.right=view.width/2/scale;
      camera.top=view.height/2/scale;
      camera.bottom=-view.height/2/scale;
      const axis=40*Math.cos(elevation)/Math.SQRT2;
      camera.position.set(x+axis,40*Math.sin(elevation),z+axis);
      camera.lookAt(x,0,z);
      camera.updateProjectionMatrix();

      const floor=svg.querySelector<SVGGElement>(":scope > [data-three-ground]");
      if (!floor) return;
      updateLayer(ground,floor.dataset.threeGround??"",()=>{
        // Dress only the rasterized Three.js floor. The original/fallback SVG keeps its art.
        const meadow=floor.cloneNode(true) as SVGGElement;
        meadow.querySelectorAll("[data-three-flat-grass],[data-three-flat-shadow]").forEach(mark=>mark.remove());
        meadow.querySelectorAll<SVGElement>("[data-three-tile]").forEach(tile=>{
          if(tile.getAttribute("stroke")==="none")tile.remove();
          else {tile.setAttribute("fill","none");tile.setAttribute("stroke-opacity",".55");}
        });
        return backdropMarkup+meadow.innerHTML;
      },
        floorBounds,texture=>{
          groundMesh.material.map=texture;
          groundMesh.material.needsUpdate=true;
          groundMesh.visible=true;
        });

      grass.setExcludedTiles([...svg.querySelectorAll<SVGGElement>(":scope > [data-three-grass-exclusion]")].map(node=>({
        x:Number(node.dataset.threeX),z:Number(node.dataset.threeZ),
      })));
      canvas.dataset.grassBlades=String(grass.layer.bladeCount);
      const seen=new Set<string>(), seenPlants=new Set<string>();
      trees.forEach(({model})=>{model.object.visible=false;});
      furnishings.forEach(({object})=>{object.visible=false;});
      if(shop)shop.visible=false;
      if(nimo)nimo.object.visible=false;
      canvas.dataset.nimoPose="sprite";
      delete canvas.dataset.nimoHelmet;
      delete canvas.dataset.nimoThought;
      shopFooting.object.visible=false;
      svg.querySelectorAll<SVGGElement>(":scope > [data-three-entity]").forEach((node,order)=>{
        const {threeEntity:id,threeX,threeZ,threeFruit:fruit}=node.dataset;
        if (!id) return;
        const x=Number(threeX),z=Number(threeZ),drawOrder=order*2+1;
        if(nimo&&node.dataset.threeNimo){
          const mode=node.dataset.threeNimo;
          nimo.place(x,z,mode,Number(node.dataset.threeStride??0),Number(node.dataset.threeLift??0),
            node.dataset.threeHeading===undefined?undefined:Number(node.dataset.threeHeading),node.dataset.threeNimoGlow==="true",
            node.dataset.threeNimoHelmet==="true",drawOrder,0,mode==="think",
            node.dataset.threeLookHeading===undefined?undefined:Number(node.dataset.threeLookHeading));
          canvas.dataset.nimoThought=String(mode==="think");
          canvas.dataset.nimoPose=mode;
          canvas.dataset.nimoHelmet=node.dataset.threeNimoHelmet==="true"?"worn":"off";
          return;
        }
        const kind=node.dataset.threePlanting;
        if(kind){
          const stage=node.dataset.threePlotStage??"empty";
          const rawCrop=node.dataset.threePlotCrop??"";
          const crop=isAllotmentCrop(rawCrop)?rawCrop:"turnip";
          const key=kind==="plot"?[stage,crop].join(":"):kind;
          seenPlants.add(id);
          let prop=planting.get(id);
          if(!prop||prop.key!==key){
            if(prop){scene.remove(prop.model.object);prop.model.dispose();}
            const model=kind==="plot"?makeAllotmentBed(toneRamp,stage,crop,ALLOTMENT_CROPS[crop].color)
              :makeGardenShrub(toneRamp,id);
            model.object.position.set(x,0,z);scene.add(model.object);sun.invalidate();
            prop={key,model};planting.set(id,prop);
          }
          prop.model.select?.(node.dataset.threeSelected==="true");
          return;
        }
        let art:SVGGElement=node;
        let anchor={x,y:0,z};
        if(fruit==="amber"||fruit==="blue"||fruit==="red"){
          let tree=trees.get(id);
          if(tree?.fruit!==fruit){
            if(tree){scene.remove(tree.model.object);tree.model.dispose();}
            tree={fruit,model:makeFruitTree(id,fruit)};
            illustrateGardenProp(tree.model.object,toneRamp);
            tagSolidShadowCasters(tree.model.object);
            sun.invalidate();
            trees.set(id,tree);scene.add(tree.model.object);
          }
          tree.model.object.position.set(x,0,z);
          tree.model.object.visible=true;
          tree.model.select(node.dataset.threeSelected==="true");
          orderShop(tree.model.object,drawOrder);
          return;
        }
        const furnishing=furnishings.get(id);
        if(furnishing){
          const center=id===BENCH_ID?benchCenter(x,z):id===ORACLE_ID?oracleDisplayCenter(x,z):{x,z};
          if(id===ORACLE_ID){
            const awake=node.dataset.threeOracleAwake==="true";
            oracle.setAwake(awake);
            canvas.dataset.oracleAwake=String(awake);
          }
          furnishing.object.position.set(center.x,0,center.z);
          furnishing.object.visible=true;
          furnishing.select(node.dataset.threeSelected==="true");
          orderShop(furnishing.object,drawOrder);
          const seated=node.querySelector<SVGGElement>("[data-three-seated]");
          if(!seated)return;
          const seat=benchDisplayPoint(x,z,0,.06);
          const mode=seated.dataset.threeSeated==="bench-sleep"?"bench-sleep":"bench-rest";
          if(nimo){
            const helmet=seated.dataset.threeNimoHelmet==="true";
            const thinking=mode==="bench-rest"&&seated.dataset.threeNimoThinking==="true";
            nimo.place(seat.x,seat.z,mode,0,0,undefined,false,helmet,drawOrder+1,.31,thinking);
            canvas.dataset.nimoThought=String(thinking);
            canvas.dataset.nimoPose=mode;
            canvas.dataset.nimoHelmet=helmet?"worn":"off";
            return;
          }
          art=seated;
          anchor={...seat,y:.25};
        }
        if(id===SHOP_ID&&shop){
          const center=shopDisplayCenter(Number(threeX),Number(threeZ));
          shop.position.set(center.x,0,center.z);
          shop.visible=true;
          orderShop(shop,drawOrder);
          shopFooting.object.position.set(center.x,0,center.z);
          shopFooting.object.visible=true;
          shopFooting.select(node.dataset.threeSelected==="true");
          return;
        }
        seen.add(id);
        let asset=entities.get(id);
        if (!asset) {
          const object=new Sprite(new SpriteMaterial({depthTest:false,depthWrite:false,toneMapped:false}));
          object.name=id;
          object.visible=false;
          scene.add(object);
          asset={object,key:"",generation:0,pending:false};
          entities.set(id,asset);
        }
        const sprite=asset.object;
        sprite.position.set(anchor.x,anchor.y,anchor.z);
        sprite.renderOrder=drawOrder+1;
        const key=art.innerHTML;
        if (key===asset.key) return;
        const bounds=art.getBBox();
        const pad=8;
        const frame={x:bounds.x-pad,y:bounds.y-pad,width:bounds.width+2*pad,height:bounds.height+2*pad};
        updateLayer(asset,key,()=>key,frame,texture=>{
          sprite.material.map=texture;
          sprite.material.needsUpdate=true;
          sprite.center.set(-frame.x/frame.width,(frame.y+frame.height+2)/frame.height);
          sprite.scale.set(frame.width/scale,frame.height/scale,1);
          sprite.visible=true;
        });
      });
      for(const [id,prop] of planting){
        if(seenPlants.has(id))continue;
        scene.remove(prop.model.object);prop.model.dispose();planting.delete(id);sun.invalidate();
      }
      canvas.dataset.plantingModels=[...seenPlants].sort().join(",");
      canvas.dataset.fruitTrees=[...trees].filter(([,t])=>t.model.object.visible)
        .map(([id,t])=>id+":"+t.fruit).sort().join(",");
      canvas.dataset.gardenProps=[...furnishings].filter(([,p])=>p.object.visible).map(([id])=>id).join(",");
      for(const [id,asset] of entities){
        if(seen.has(id))continue;
        asset.generation++;
        asset.texture?.dispose();
        asset.object.material.dispose();
        scene.remove(asset.object);
        entities.delete(id);
      }
      if(hoveredId)hoverObject(hoveredId);
      queueDraw();
    } catch { fail(); }
  }

  const resize=new ResizeObserver(sync);
  resize.observe(svg);
  sync();
  return {
    sync,hoverObject,
    dispose(){
      stopped=true;
      cancelAnimationFrame(raf);
      resize.disconnect();
      visibility.disconnect();
      document.removeEventListener("visibilitychange",queueDraw);
      reducedMotion.removeEventListener("change",queueDraw);
      grass.dispose();
      lockedGrass.dispose();
      canvas.removeEventListener("webglcontextlost",fail);
      for (const asset of entities.values()) {
        asset.texture?.dispose();
        asset.object.material.dispose();
      }
      trees.forEach(({model})=>model.dispose());
      plantingHover.dispose();
      planting.forEach(({model})=>model.dispose());
      furnishings.forEach(prop=>prop.dispose());
      if(shop)disposeThreeShop(shop);
      appearanceRequest?.abort();window.clearInterval(appearanceTimer);
      window.removeEventListener("storage",updateAppearance);window.removeEventListener("nimo:appearance",updateAppearance);document.removeEventListener("visibilitychange",updateAppearance);
      nimo?.dispose();
      shopFooting.dispose();
      toneRamp.dispose();
      sun.dispose();
      ground.texture?.dispose();
      groundMesh.geometry.dispose();
      groundMesh.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
