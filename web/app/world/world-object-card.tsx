"use client";

import {DISCOVERY_MARKER_ID} from "../../../shared/world-model/discovery-marker";
import {unpackGalleryInk} from "../../../shared/world-model/gallery-wall";
import {useEffect,useMemo,useRef} from "react";
import {objectById,observableProperties} from "../../../shared/world-model/world-map";
import {VENDING_ITEMS} from "../../../shared/world-model/vending-catalogue";
import {objectOptions,saleShelf,trowelShelf} from "./world-object-options";
import {gardenObjectTitle} from "./garden-object-names";
import TerminalWebsites from "./terminal-websites";
import {SketchCanvas} from "../artworks/sketch-canvas";
import type {Snapshot} from "./world-snapshot";
import "./world-object-card.css";

export type ObjectView="card"|"menu"|"options"|"inspect"|"stock"|"fruit"|"exhibition"|"websites";

function CloseObjectCardButton({onClose}:{onClose:()=>void}){
  return <button type="button" aria-label="Close object card" onClick={onClose}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
      <path d="M4 4l8 8M12 4l-8 8"/>
    </svg>
  </button>;
}

export default function WorldObjectCard({data,selection,onView,onClose,isOwner}:{
  data:Snapshot;isOwner:boolean;selection:{id:string;view:ObjectView};onView:(view:ObjectView)=>void;onClose:()=>void;
}){
  const {id,view}=selection;
  const galleryInk=view==="exhibition"?data.galleryWall?.ink:undefined;
  const galleryStrokes=useMemo(()=>galleryInk?unpackGalleryInk(galleryInk):[],[galleryInk]);
  const plot=data.garden?.plots.find(plot=>plot.id===id);
  const object=plot?{id,x:plot.x,y:plot.y,kind:"plot" as const}:objectById(id);
  const detail=data.objects?.find(o=>o.id===id);
  const tree=data.food?.trees.find(t=>t.id===id);
  const panel=useRef<HTMLElement>(null);
  const closeRef=useRef(onClose);
  useEffect(()=>{closeRef.current=onClose;},[onClose]);
  useEffect(()=>{
    function escape(e:KeyboardEvent){
      if(e.key!=="Escape")return;
      closeRef.current();
      document.querySelector<SVGElement>(`[data-garden-object="${CSS.escape(id)}"]`)?.focus();
    }
    function outside(e:PointerEvent){
      const target=e.target;
      if(target instanceof Element&&!panel.current?.contains(target)&&!target.closest("[data-garden-object]"))closeRef.current();
    }
    document.addEventListener("keydown",escape);
    document.addEventListener("pointerdown",outside);
    return()=>{document.removeEventListener("keydown",escape);document.removeEventListener("pointerdown",outside);};
  },[id]);
  useEffect(()=>{if(view!=="card")panel.current?.querySelector<HTMLButtonElement>("[data-object-first]")?.focus({preventScroll:true});},[view,id]);
  if(id===DISCOVERY_MARKER_ID&&data.discoveryMarker){
    const marker=data.discoveryMarker;
    return <aside ref={panel} className="garden-object-card" aria-label="Discovery Marker">
      <header>
        <div><small>Field notes</small><h2>Discovery Marker</h2></div>
        <div className="garden-object-controls"><CloseObjectCardButton onClose={onClose}/></div>
      </header>
      <div className="garden-object-body">
        <p>A small cairn at ({marker.x+1}, {marker.y+1}), proposed by Nimo.</p>
        <blockquote>{marker.note}</blockquote>
      </div>
    </aside>;
  }
  if(!object)return null;
  const {name,nimoLabel}=gardenObjectTitle(object,detail?.label);
  const stock=object.kind==="store"||object.kind==="machine";
  const primary:ObjectView=object.kind==="gallery_wall"?"exhibition":stock?"stock":object.kind==="tree"?"fruit":"options";
  const primaryLabel=object.kind==="gallery_wall"?"View displayed sketch":object.kind==="store"?(trowelShelf(data)?"Browse shop":"See what it buys"):object.kind==="machine"?"Browse stock":object.kind==="tree"?"View fruit":"Nimo’s options";
  const options=objectOptions(data,object);
  const shelves=data.vending?.items.length?data.vending.items:VENDING_ITEMS;
  const latest=detail?.observations[0];
  const showWebsites=isOwner&&object.kind==="terminal";
  const isOpen=view!=="card"&&view!=="menu";
  return <aside ref={panel} className="garden-object-card" data-view={view} aria-label={name+" field guide"}>
    <header>
      <div><small>{view==="inspect"?"Field notes":view==="stock"?"Garden counter":view==="exhibition"?"Chosen by Nimo":"In the garden"}</small><h2>{name}</h2>{nimoLabel&&<p className="garden-object-personal-label"><span>Nimo’s label:</span> {nimoLabel}</p>}</div>
      <div className="garden-object-controls">
        <button type="button" aria-label="Object options" aria-expanded={view==="menu"} onClick={()=>onView(view==="menu"?"card":"menu")}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="currentColor">
            <circle cx="4" cy="9" r="1.5"/><circle cx="9" cy="9" r="1.5"/><circle cx="14" cy="9" r="1.5"/>
          </svg>
        </button>
        <CloseObjectCardButton onClose={onClose}/>
      </div>
    </header>
    {view==="card"&&<div className="garden-object-summary">
      <button type="button" onClick={()=>onView(primary)}>{primaryLabel} <span aria-hidden="true">›</span></button>
      {primary!=="options"&&<button type="button" onClick={()=>onView("options")}>Nimo’s options</button>}
      {showWebsites&&<button type="button" onClick={()=>onView("websites")}>Websites <span aria-hidden="true">›</span></button>}
    </div>}
    {view==="menu"&&<div className="garden-object-menu" aria-label="Object actions">
      <button type="button" data-object-first onClick={()=>onView(primary)}>{primaryLabel} <span aria-hidden="true">›</span></button>
      {showWebsites&&<button type="button" onClick={()=>onView("websites")}>Websites <span aria-hidden="true">›</span></button>}
      <button type="button" onClick={()=>onView("inspect")}>Inspect <span aria-hidden="true">›</span></button>
      {primary!=="options"&&<button type="button" onClick={()=>onView("options")}>Nimo’s options <span aria-hidden="true">›</span></button>}
    </div>}
    {isOpen&&<div className="garden-object-body">
      <button type="button" data-object-first className="garden-object-back" onClick={()=>onView("menu")}>‹ Object menu</button>
      {showWebsites&&view==="websites"&&<TerminalWebsites/>}
      {view==="inspect"&&<div className="garden-object-note">
        <p>{observableProperties(object).appearance}</p>
        {latest&&<p><strong>Last inspected by Nimo</strong><br/><time dateTime={latest.at}>{new Date(latest.at).toLocaleString()}</time>{latest.comparison&&<> · {latest.comparison}</>}
          {latest.properties.appearance!==observableProperties(object).appearance&&latest.properties.appearance&&<><br/>{latest.properties.appearance}</>}</p>}
        {detail?.note&&<p><strong>Nimo’s note</strong><br/>{detail.note}</p>}
      </div>}
      {view==="exhibition"&&(data.galleryWall?
        <figure className="garden-gallery-art">
          <SketchCanvas drawing={{...data.galleryWall,strokes:galleryStrokes}}/>
          <figcaption>{data.galleryWall.title}</figcaption>
        </figure>:<p>The frame is empty until Nimo hangs one of his finished sketches.</p>)}
      {view==="fruit"&&<p>{tree?.seen_fruit?
        <>Nimo last saw {tree.last_seen_stock??"an unknown number of"} {tree.seen_fruit} fruit. This isn’t live stock.</>:
        <>Nimo hasn’t recorded fruit on this tree yet.</>}</p>}
      {view==="stock"&&(object.kind==="store"?<>
        {trowelShelf(data)?<><p>For sale</p><ul className="garden-object-shelf"><li><strong>{trowelShelf(data)!.label}</strong><span>{trowelShelf(data)!.owned?"Owned":trowelShelf(data)!.price+" coins"}</span><small>Reusable · 1 bag slot · moves or clears wildflower patches</small></li></ul><p>The shop buys</p></>:<p>The shop buys from Nimo rather than selling stock.</p>}
        <ul className="garden-object-shelf">{saleShelf(data).map(item=>
          <li key={item.id}><strong>{item.label}</strong><span>{item.price} coin{item.price===1?"":"s"} each{item.count? ` · ${item.count} held`:""}</span></li>)}</ul>
      </>:<>
        {!data.vending?.inspected&&<p>Nimo still needs to inspect the machine before buying.</p>}
        <ul className="garden-object-shelf">{shelves.map(item=>
          <li key={item.id}><strong>{item.label}</strong><span>{item.id==="mining_helmet"&&data.vending?.miningHelmetEquipped?"Owned":item.available?`${item.price} coins`:"Coming soon"}</span><small>{item.description}</small></li>)}</ul>
      </>)}
      {(view==="options"||view==="stock"||view==="fruit")&&<section className="garden-object-action-list" aria-label="Nimo’s options">
        <h3>Nimo’s options</h3>
        <ul>{options.map(option=><li key={option.action}><span>{option.action}</span><small>{option.reason??"Can try now"}</small></li>)}</ul>
        <p>Read-only. Based on this snapshot, not his next decision.</p>
      </section>}
    </div>}
  </aside>;
}
