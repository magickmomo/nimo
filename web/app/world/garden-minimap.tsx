"use client";
import {memo,useEffect,useId,useMemo,useRef,useState,type KeyboardEvent} from "react";
import {WORLD_SIZE} from "../../../shared/world-model/world-map";
import {gardenMinimapTiles,minimapKeyTarget,type MinimapSource} from "./garden-minimap-model";
import "./garden-minimap.css";

export default memo(function GardenMinimap({objects,plots,fruitTrees,flowers,marker,nimo,shopModel}:MinimapSource){
  const panelId=useId(), headingId=useId();
  const toggle=useRef<HTMLButtonElement>(null);
  const grid=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  const [selected,setSelected]=useState(0);
  const [hovered,setHovered]=useState<number|null>(null);
  const nextFocus=useRef<number|null>(null);
  const x=nimo?Math.round(nimo.x):null,y=nimo?Math.round(nimo.y):null;
  const tiles=useMemo(()=>open?gardenMinimapTiles({objects,plots,fruitTrees,flowers,marker,
    nimo:x!==null&&y!==null?{x,y}:null,shopModel}):[],[open,objects,plots,fruitTrees,flowers,marker,x,y,shopModel]);
  const detail=tiles[hovered??selected];
  const tracks=`repeat(${WORLD_SIZE}, minmax(0, 1fr))`;
  const gesture=(e:KeyboardEvent,i:number)=>{
    const target=minimapKeyTarget(tiles[i],e.key);
    if(!target)return;
    e.preventDefault();
    const next=target.y*WORLD_SIZE+target.x;
    if(next===selected)return;
    nextFocus.current=next;
    setHovered(null);
    setSelected(next);
  };
  useEffect(()=>{
    if(nextFocus.current===null)return;
    grid.current?.querySelector<HTMLButtonElement>(`[data-garden-tile-index="${nextFocus.current}"]`)?.focus({preventScroll:true});
    nextFocus.current=null;
  },[selected]);
  return <div className="garden-minimap" onKeyDown={e=>{
    if(e.key!=="Escape"||!open)return;
    e.stopPropagation();
    setOpen(false);
    setHovered(null);
    toggle.current?.focus();
  }}>
    <button type="button" ref={toggle} className="garden-minimap-toggle" aria-label={open?"Close garden map":"Open garden map"}
      title={open?"Close garden map":"Open garden map"} aria-expanded={open} aria-controls={panelId}
      onClick={()=>{setOpen(!open);setHovered(null);}}>
      <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m2.5 4 5-2 5 2 5-2v13.5l-5 2-5-2-5 2zM7.5 2v13.5M12.5 4v13.5"/>
      </svg>
    </button>
    <section className="garden-minimap-panel" id={panelId} aria-labelledby={headingId} hidden={!open}>
      {open&&<>
        <div className="garden-minimap-heading"><strong id={headingId}>Garden map</strong><span>{WORLD_SIZE} × {WORLD_SIZE} · North ↑</span></div>
        <div className="garden-minimap-grid" ref={grid} style={{gridTemplateColumns:tracks,gridTemplateRows:tracks}}
          role="group" aria-label="Garden tiles. Use arrow keys to move.">
          {tiles.map((tile,i)=>{
            const first=tile.features.find(f=>f.kind!=="nimo");
            const hasNimo=tile.features.some(f=>f.kind==="nimo");
            const contents=tile.features.map(f=>f.label).join("; ")||"Open grass";
            return <button key={i} className="garden-minimap-tile" type="button"
              data-garden-tile-index={i} data-kind={first?.kind??"grass"} data-nimo={hasNimo||undefined}
              aria-label={`Column ${tile.x+1}, row ${tile.y+1}: ${contents}`}
              aria-pressed={selected===i} tabIndex={selected===i?0:-1}
              onPointerEnter={e=>{if(e.pointerType!=="touch")setHovered(i);}}
              onPointerLeave={()=>setHovered(value=>value===i?null:value)}
              onKeyDown={e=>gesture(e,i)} onFocus={()=>setSelected(i)}
              onClick={()=>{setHovered(null);setSelected(i);}}>
              <span aria-hidden="true">{first?.symbol}</span>
            </button>;
          })}
        </div>
        {detail&&<div className="garden-minimap-detail">
          <strong>Tile ({detail.x+1}, {detail.y+1})</strong>
          <span>{detail.features.map(f=>f.label).join(" · ")||"Open grass"}</span>
        </div>}
      </>}
    </section>
  </div>;
});
