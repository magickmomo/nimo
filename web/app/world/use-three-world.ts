"use client";

import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from "react";
import {useGardenRendererChoice} from "./use-garden-renderer-choice";
import type {MapProjection} from "./three-world-projection";

type Status="loading"|"ready"|"fallback";

// This only touches the view: one opt-in renderer shares the original SVG's
// camera, art, movement and hit targets. The default never loads Three.js.
export function useThreeWorld(svg:RefObject<SVGSVGElement|null>,projection:MapProjection){
  const host=useRef<HTMLDivElement>(null);
  const mounted=useRef<{sync():void;dispose():void}|null>(null);
  const active=useGardenRendererChoice();
  const [status,setStatus]=useState<Status>("loading");
  useEffect(()=>{
    if(!active){
      setStatus("loading");
      return;
    }
    let cancelled=false;
    const timeout=window.setTimeout(()=>{
      if(cancelled)return;
      cancelled=true;
      mounted.current?.dispose();
      mounted.current=null;
      setStatus("fallback");
    },8000);
    void import("./three-world").then(({mountThreeWorld})=>{
      if(cancelled||!host.current||!svg.current)return;
      mounted.current=mountThreeWorld(host.current,svg.current,projection,next=>{
        if(cancelled)return;
        if(next!=="loading")window.clearTimeout(timeout);
        setStatus(next);
      });
    }).catch(()=>{
      window.clearTimeout(timeout);
      if(!cancelled)setStatus("fallback");
    });
    return ()=>{
      cancelled=true;
      window.clearTimeout(timeout);
      mounted.current?.dispose();
      mounted.current=null;
    };
  },[active,projection,svg]);
  useLayoutEffect(()=>{mounted.current?.sync();});
  return {host,active,status};
}
