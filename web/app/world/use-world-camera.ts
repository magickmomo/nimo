"use client";

import {useLayoutEffect,useRef,useState} from "react";
import type {Point} from "../../lib/world-map";

const OVERVIEW_ZOOM = 1;
const FOLLOW_FRAME_HEIGHT = 185;
const OVERVIEW_STOPS = [.55,.7,.85,1,1.25,1.55,1.95,2.45,3.1,4,5];
const FOLLOW_STOPS = [.55,.7,.85,1,1.25,1.55,1.95];

/** Owns overview/follow zoom and responsive viewport dimensions, not Nimo's timeline. */
export function useWorldCamera(focalPoint:Point,seated:boolean,baseWidth:number,baseHeight:number) {
  const viewportRef=useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(OVERVIEW_ZOOM);
  const [follow, setFollow] = useState(false);
  const [viewportSize,setViewportSize]=useState({width:baseWidth,height:baseHeight});
  useLayoutEffect(()=>{
    const viewport=viewportRef.current;
    if(!viewport)return;
    const measure=()=>{
      const {width,height}=viewport.getBoundingClientRect();
      if(width>0&&height>0)setViewportSize(old=>old.width===width&&old.height===height?old:{width,height});
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(viewport);
    return ()=>observer.disconnect();
  },[]);
  const {width,height}=viewportSize;
  const scale=(follow?Math.min(width,height)/FOLLOW_FRAME_HEIGHT:Math.min(width/baseWidth,height/baseHeight))*zoom;
  const viewWidth=width/scale,viewHeight=height/scale;
  const viewX=(follow?focalPoint.x:baseWidth/2)-viewWidth/2;
  const viewY=(follow?focalPoint.y-(seated?25:11):baseHeight/2)-viewHeight/2;
  const stops=follow?FOLLOW_STOPS:OVERVIEW_STOPS;
  const zoomIndex=stops.indexOf(zoom);
  const resetCamera=()=>{setFollow(false);setZoom(OVERVIEW_ZOOM);};
  const toggleFollow=()=>{setFollow(!follow);setZoom(OVERVIEW_ZOOM);};
  return {viewportRef,viewX,viewY,viewWidth,viewHeight,follow,resetCamera,toggleFollow,
    zoomIn:()=>setZoom(stops[zoomIndex+1]),zoomOut:()=>setZoom(stops[zoomIndex-1]),
    canZoomIn:zoomIndex<stops.length-1,canZoomOut:zoomIndex>0};
}
