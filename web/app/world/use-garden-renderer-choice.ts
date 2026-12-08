"use client";

import {useSyncExternalStore} from "react";
import {gardenRendererChange,gardenRendererUrl,usesThreeRenderer} from "../../lib/garden-renderer";

function subscribe(onChange:()=>void){
  window.addEventListener(gardenRendererChange,onChange);
  window.addEventListener("popstate",onChange);
  return ()=>{
    window.removeEventListener(gardenRendererChange,onChange);
    window.removeEventListener("popstate",onChange);
  };
}
const current=()=>usesThreeRenderer(window.location.search);
const serverDefault=()=>false;

export function useGardenRendererChoice(){
  return useSyncExternalStore(subscribe,current,serverDefault);
}

export function toggleGardenRenderer(){
  const next=!current();
  window.history.replaceState(window.history.state,"",gardenRendererUrl(window.location.href,next));
  window.dispatchEvent(new Event(gardenRendererChange));
}
