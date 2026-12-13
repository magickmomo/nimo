"use client";

import {useCallback,useLayoutEffect,useRef,type PointerEvent,type RefObject} from "react";
import {mapTileAt,type MapProjection} from "./three-world-projection";

/** Track only the visual marker: hovering does not rerender the scene or change its hit targets. */
export function useMapTileHover(canvas:RefObject<SVGSVGElement|null>,map:MapProjection,size:number,viewBox:string,
  selectedId?:string|null,nativeHover?:(id:string|null)=>boolean) {
  const outline=useRef<SVGPolygonElement>(null);
  const objectOutline=useRef<SVGUseElement>(null);
  const spread=useRef<SVGFEMorphologyElement>(null);
  const pointer=useRef<{x:number;y:number}|null>(null);
  const update=useCallback(()=>{
    const svg=canvas.current,polygon=outline.current,shape=objectOutline.current;
    if(!svg||!polygon||!shape)return;
    const selected=selectedId?svg.querySelector<SVGGElement>(`[data-map-hover-object="${CSS.escape(selectedId)}"]`):null;
    const hit=!selected&&pointer.current?document.elementFromPoint(pointer.current.x,pointer.current.y):null;
    const target=hit?.closest<SVGGElement>("[data-map-hover-object]");
    const object=selected??(target&&svg.contains(target)?target:null);
    const id=object?.dataset.mapHoverObject??null;
    const drawnInThree=nativeHover?.(id)??false;
    if(object&&id){
      polygon.removeAttribute("data-hovered-tile");
      polygon.setAttribute("visibility","hidden");
      shape.setAttribute("data-hovered-object",id);
      if(selected)shape.setAttribute("data-selected-outline",id);
      else shape.removeAttribute("data-selected-outline");
      const art=object.querySelector<SVGGElement>(":scope > [data-map-hover-art]");
      if(art?.id&&!drawnInThree){
        shape.setAttribute("href","#"+art.id);
        shape.setAttribute("transform",object.getAttribute("transform")??"");
        const scale=svg.getScreenCTM()?.a??1;
        spread.current?.setAttribute("radius",String(Math.min(6,2/Math.max(.1,Math.abs(scale)))));
        shape.setAttribute("visibility","visible");
      }else shape.setAttribute("visibility","hidden");
      return;
    }
    shape.removeAttribute("data-hovered-object");
    shape.removeAttribute("data-selected-outline");
    shape.removeAttribute("href");
    shape.setAttribute("visibility","hidden");
    const matrix=pointer.current&&svg.getScreenCTM();
    if(pointer.current&&matrix&&hit&&svg.contains(hit)){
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
  },[canvas,map,size,selectedId,nativeHover]);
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
  return {outline,objectOutline,spread,handlers:{onPointerEnter:move,onPointerMove:move,onPointerDown:clear,
    onPointerUp:move,onPointerLeave:clear,onPointerCancel:clear}};
}
