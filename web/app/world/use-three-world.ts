"use client";

import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from "react";
import type {MapProjection} from "./three-world-projection";

type Status="loading"|"ready"|"fallback";

// This only touches the view: one opt-in renderer shares the original SVG's
// camera, art, movement and hit targets. The default never loads Three.js.
export function useThreeWorld(svg:RefObject<SVGSVGElement|null>,projection:MapProjection){
  const host=useRef<HTMLDivElement>(null);
  const mounted=useRef<{sync():void;dispose():void}|null>(null);
  const [optedIn,setOptedIn]=useState(false);
  const [active,setActive]=useState(false);
  const [status,setStatus]=useState<Status>("loading");
  useEffect(()=>{
    if(new URLSearchParams(window.location.search).get("renderer")!=="three")return;
    setOptedIn(true);
    setActive(true);
  },[]);
  useEffect(()=>{
    if(!active)return;
    let cancelled=false;
    void import("./three-world").then(({mountThreeWorld})=>{
      if(cancelled||!host.current||!svg.current)return;
      mounted.current=mountThreeWorld(host.current,svg.current,projection,next=>{
        if(!cancelled)setStatus(next);
      });
    }).catch(()=>{if(!cancelled)setStatus("fallback");});
    return ()=>{
      cancelled=true;
      mounted.current?.dispose();
      mounted.current=null;
    };
  },[active,projection,svg]);
  useLayoutEffect(()=>{mounted.current?.sync();});
  return {host,optedIn,active,status,toggle(){
    setStatus("loading");
    setActive(value=>!value);
  }};
}
