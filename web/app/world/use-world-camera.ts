"use client";

import {useLayoutEffect,useRef,useState} from "react";
import type {Point} from "../../lib/world-map";

import {nextZoom,pinchCenter,THREE_OPENING_ZOOM} from "./world-camera-zoom";
import {useMapPinch} from "./use-map-pinch";
const FOLLOW_FRAME_HEIGHT = 185;
const OVERVIEW_STOPS = [.55,.7,.85,1,1.25,1.55,1.95,2.45,3.1,4,5];
const FOLLOW_STOPS = [.55,.7,.85,1,1.25,1.55,1.95];

/** Owns overview/follow zoom and responsive viewport dimensions, not Nimo's timeline. */
export function useWorldCamera(focalPoint:Point,seated:boolean,baseWidth:number,baseHeight:number,three:boolean,onPinchStart:()=>void,initialFollow=true) {
  const viewportRef=useRef<HTMLDivElement>(null);
  const [manualZoom,setZoom]=useState<number|null>(null);
  const [center,setCenter]=useState<Point|null>(null);
  const [follow, setFollow] = useState(initialFollow);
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
  const zoom=manualZoom??(follow||!three?1:THREE_OPENING_ZOOM);
  const scale=(follow?Math.min(width,height)/FOLLOW_FRAME_HEIGHT:Math.min(width/baseWidth,height/baseHeight))*zoom;
  const viewWidth=width/scale,viewHeight=height/scale;
  const x=follow?focalPoint.x:center?.x??baseWidth/2;
  const y=follow?focalPoint.y-(seated?25:11):center?.y??baseHeight/2;
  const stops=follow?FOLLOW_STOPS:OVERVIEW_STOPS;
  const pinchHandlers=useMapPinch({zoom,x,y,scale},(start,gap,px,py)=>{
    const next=Math.max(stops[0],Math.min(stops[stops.length-1],start.view.zoom*gap/start.gap));
    setZoom(next);
    if(!follow){
      const nextScale=next/start.view.zoom*start.view.scale;
      setCenter({
        x:Math.max(baseWidth*.14,Math.min(baseWidth*.86,pinchCenter(start.view.x,start.x,px,start.view.scale,nextScale))),
        y:Math.max(baseHeight*.14,Math.min(baseHeight*.86,pinchCenter(start.view.y,start.y,py,start.view.scale,nextScale))),
      });
    }
  },onPinchStart);
  const resetZoom=()=>{setZoom(null);setCenter(null);};
  const resetCamera=()=>{setFollow(false);resetZoom();};
  const toggleFollow=()=>{setFollow(!follow);resetZoom();};
  return {viewportRef,viewX:x-viewWidth/2,viewY:y-viewHeight/2,viewWidth,viewHeight,
    follow,resetCamera,toggleFollow,pinchHandlers,
    zoomIn:()=>setZoom(nextZoom(stops,zoom,1)),zoomOut:()=>setZoom(nextZoom(stops,zoom,-1)),
    canZoomIn:zoom<stops[stops.length-1]-.0001,canZoomOut:zoom>stops[0]+.0001};
}
