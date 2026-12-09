"use client";

import {useEffect,useRef,useState} from "react";
import "./shop-corner.css";

export default function ShopCornerPreview(){
  const host=useRef<HTMLDivElement>(null);
  const reset=useRef<()=>void>(()=>{});
  const [state,setState]=useState<"loading"|"ready"|"error">("loading");
  useEffect(()=>{
    let ended=false;let dispose:(()=>void)|undefined;
    const element=host.current;
    if(!element)return;
    void import("./shop-corner-scene")
      .then(({createShopCorner})=>createShopCorner(element,()=>ended))
      .then(scene=>{if(!scene)return;if(ended){scene.dispose();return;}
        dispose=scene.dispose;reset.current=scene.reset;setState("ready");})
      .catch(error=>{if(!ended){console.error("Shop corner could not render:",error);setState("error");}});
    return ()=>{ended=true;dispose?.();};
  },[]);
  return <section className="shop-corner-preview">
    <div className="shop-corner-frame">
      <div className="shop-corner-canvas" ref={host} data-scene={state}
        role="img" aria-label="A 3D view of Nimo’s shop tucked under trees beside a soft dirt path" />
      {state!=="ready"&&<div className="shop-corner-loading" role="status">
        {state==="error"?"The 3D preview couldn’t load. Try refreshing in a WebGL-enabled browser.":"Opening the garden…"}
      </div>}
    </div>
    <div className="shop-corner-caption">
      <div><span className="shop-corner-kicker">NIMO’S GARDEN · STUDY 01</span><h1>The shop corner</h1></div>
      {state==="ready"&&<div className="shop-corner-actions"><span>Drag to look around</span>
        <button type="button" onClick={()=>reset.current()}>Reset view</button></div>}
    </div>
  </section>;
}
