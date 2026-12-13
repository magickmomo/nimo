"use client";

import {useCallback,useLayoutEffect,useRef,type PointerEvent,type RefObject} from "react";
import {mapTileAt,type MapProjection} from "./three-world-projection";

/** Track only the visual marker: hovering does not rerender the scene or change its hit targets. */
export function useMapTileHover(canvas:RefObject<SVGSVGElement|null>,map:MapProjection,size:number,viewBox:string) {
  const outline=useRef<SVGPolygonElement>(null);
  const pointer=useRef<{x:number;y:number}|null>(null);
  const update=useCallback(()=>{
    const svg=canvas.current,polygon=outline.current;
    if(!svg||!polygon)return;
    const matrix=pointer.current&&svg.getScreenCTM();
    if(pointer.current&&matrix){
      const point=svg.createSVGPoint();
      point.x=pointer.current.x;
      point.y=pointer.current.y;
      const position=point.matrixTransform(matrix.inverse());
      const tile=mapTileAt(map,size,position.x,position.y);
      if(tile){
        const x=map.originX+(tile.x-tile.y)*map.halfTileWidth;
        const y=map.originY+(tile.x+tile.y)*map.halfTileHeight;
        polygon.setAttribute("transform",`translate(${x} ${y})`);
        polygon.setAttribute("data-hovered-tile",`${tile.x+1},${tile.y+1}`);
        polygon.setAttribute("visibility","visible");
        return;
      }
    }
    polygon.removeAttribute("data-hovered-tile");
    polygon.setAttribute("visibility","hidden");
  },[canvas,map,size]);
  useLayoutEffect(update,[update,viewBox]);
  useLayoutEffect(()=>{
    const svg=canvas.current;
    if(!svg)return;
    const observer=new ResizeObserver(update);
    observer.observe(svg);
    return()=>observer.disconnect();
  },[canvas,update]);
  function clear(){
    pointer.current=null;
    update();
  }
  function move(event:PointerEvent<SVGSVGElement>){
    if(event.pointerType!=="mouse"||event.buttons!==0){clear();return;}
    pointer.current={x:event.clientX,y:event.clientY};
    update();
  }
  return {outline,handlers:{onPointerEnter:move,onPointerMove:move,onPointerDown:clear,
    onPointerUp:move,onPointerLeave:clear,onPointerCancel:clear}};
}
