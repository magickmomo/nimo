"use client";

import {useEffect,useRef,useState} from "react";
import "./shop-corner.css";

export default function ShopCornerPreview({full=false}:{full?:boolean}){
  const host=useRef<HTMLDivElement>(null);
  const reset=useRef<()=>void>(()=>{});
  const zoom=useRef<(scale:number)=>void>(()=>{});
  const [state,setState]=useState<"loading"|"ready"|"error">("loading");
  useEffect(()=>{
    let ended=false;let dispose:(()=>void)|undefined;
    const element=host.current;
    if(!element)return;
    void import("./shop-corner-scene")
      .then(({createShopCorner})=>createShopCorner(element,()=>ended,full))
      .then(scene=>{if(!scene)return;if(ended){scene.dispose();return;}
        dispose=scene.dispose;reset.current=scene.reset;zoom.current=scene.zoom;setState("ready");})
      .catch(error=>{if(!ended){console.error("Shop corner could not render:",error);setState("error");}});
    return ()=>{ended=true;dispose?.();};
  },[full]);
  return <section className={full?"shop-corner-preview whole-garden-preview":"shop-corner-preview"}>
    <div className="shop-corner-frame">
      <div className="shop-corner-canvas" ref={host} data-scene={state}
        role="img" aria-label={full?"A 3D model of Nimo’s Garden with winding paths through the shop, orchard, allotments and other landmarks":"A 3D view of Nimo’s shop tucked under trees beside a soft dirt path"} />
      {state!=="ready"&&<div className="shop-corner-loading" role="status">
        {state==="error"?"The 3D preview couldn’t load. Try refreshing in a WebGL-enabled browser.":"Opening the garden…"}
      </div>}
    </div>
    <div className="shop-corner-caption">
      <div><span className="shop-corner-kicker">NIMO’S GARDEN · STUDY {full?"02":"01"}</span><h1>{full?"The whole garden":"The shop corner"}</h1></div>
      {state==="ready"&&<div className="shop-corner-actions"><span>Drag to look around</span>
        {full&&<div className="shop-corner-zoom"><button type="button" aria-label="Zoom out" onClick={()=>zoom.current(.82)}>−</button><button type="button" aria-label="Zoom in" onClick={()=>zoom.current(1.22)}>+</button></div>}
        <button type="button" onClick={()=>reset.current()}>Reset view</button></div>}
    </div>
  </section>;
}
