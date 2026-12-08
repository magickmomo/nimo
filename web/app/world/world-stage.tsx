"use client";

import {GALLERY_WALL_ID,packGalleryInk} from "../../../shared/world-model/gallery-wall";
import {useEffect,useMemo,useState} from "react";
import WorldObjectCard, {type ObjectView} from "./world-object-card";
import IsometricWorld from "./isometric-world";
import WorldInventory from "./world-inventory";
import {worldActivityLabel} from "./world-activity-status";
import GardenActivityPill from "./garden-activity-pill";
import type {WorldEvent} from "../../lib/world";
import type {Snapshot} from "./world-snapshot";

// This opt-in display sample exists only on the unmerged Vercel preview branch.
const demoCurve=(from:[number,number],via:[number,number],to:[number,number])=>
  Array.from({length:15},(_,i)=>{const t=i/14,p=1-t;return [0,1].map(k=>
    Math.round(p*p*from[k]+2*p*t*via[k]+t*t*to[k])) as [number,number];});
const demoInk=(brush:boolean,paper:string)=>{
  const dark=paper==="#163a43";
  const wash=dark?"#72a994":"#557f70", ink=dark?"#cbe0b9":"#3f665b", moon=dark?"#f4d991":"#9c692e";
  return packGalleryInk([
    {points:demoCurve([0,143],[59,82],[133,154]),color:wash,width:brush?16:5,...(brush?{opacity:.58}:{})},
    {points:demoCurve([82,159],[155,85],[240,142]),color:wash,width:brush?15:5,...(brush?{opacity:.58}:{})},
    {points:demoCurve([12,151],[70,101],[120,140]),color:ink,width:2},
    {points:demoCurve([123,147],[171,106],[228,138]),color:ink,width:2},
    {points:demoCurve([175,34],[152,55],[184,67]),color:moon,width:3},
    {points:demoCurve([175,34],[176,57],[184,67]),color:moon,width:3},
    {points:[[124,49],[128,49]],color:moon,width:3},
    {points:[[201,42],[205,42]],color:moon,width:3},
  ]);
};

export default function WorldStage({data:liveData,isOwner,clock,activityLive,onMapReady,journalEvents}:{
  data:Snapshot; isOwner:boolean; clock:number; activityLive:boolean; onMapReady:()=>void; journalEvents:readonly WorldEvent[];
}) {
  const [selection,setSelection]=useState<{id:string;view:ObjectView}|null>(null);
  const [artDemo,setArtDemo]=useState(false);
  const [demoPaper,setDemoPaper]=useState("#163a43");
  const [demoBrush,setDemoBrush]=useState(true);
  useEffect(()=>{
    if(new URLSearchParams(window.location.search).get("artDemo")==="1"){
      setArtDemo(true);
      setSelection({id:GALLERY_WALL_ID,view:"exhibition"});
    }
  },[]);
  const art=useMemo(()=>({id:-1,title:"Moon over the garden",paper_color:demoPaper,ink:demoInk(demoBrush,demoPaper)}),[demoBrush,demoPaper]);
  const data=artDemo?{...liveData,galleryWall:art}:liveData;
  const state = data?.world.state;
  const fruitItems=data?.food?.inventory??[];
  const supplyItems=data?.garden?.inventory??[];
  const flowerItems=data?.wildflowers?.inventory??[];
  const inventoryCapacity=data?.garden?.capacity??data?.food?.capacity??9;
  const coins=data?.garden?.coins??data?.vending?.coins;
  const activityLabel=worldActivityLabel({
    events:data.events??[],now:clock,lastTick:state.lastTick,offline:data.offline,
    asleep:data.scheduledAsleep,paused:data.autonomousEnabled===false,
  });
  const meters = state ? [
    { label: "Fullness", value: 1 - (state.emotions.hunger ?? 0.15), tone: "fullness", inactive:false },
    { label: "Curiosity", value: state.emotions.curiosity ?? 0.35, tone: "curiosity", inactive:false },
    { label: "Energy", value: 1, tone: "energy", inactive:false },
  ] : [];
  return <>
        {state && <div className="world-map-hud">
          <section className="world-status-strip world-floating-meters" aria-label="Nimo’s needs">
              {meters.map((item) => {
                const value = Math.max(0, Math.min(1, Number.isFinite(item.value) ? item.value : 0));
                return (
                  <div className={`world-status-item${item.inactive?" is-inactive":""}`} key={item.label}>
                    <div className="world-status-head">
                      <span className={`world-status-dot ${item.tone}`} aria-hidden="true" />
                      <span className="world-meter-label">{item.label}{item.inactive?" · Paused":""}</span>
                      <span className="world-status-percent">{Math.round(value * 100)}%</span>
                    </div>
                    <div className="world-status-bar" role="progressbar"
                      aria-label={item.tone==="energy"?"Energy (visual placeholder)":item.label} aria-valuenow={Math.round(value * 100)}
                      aria-valuemin={0} aria-valuemax={100}>
                      <div className={`world-status-fill ${item.tone}`}
                        style={{ width: `${value * 100}%` }} />
                    </div>
                  </div>
                );
              })}
          </section>
          <div className="nimo-coin-counter" role="status" aria-label={coins===undefined?"Coin balance unavailable":`Nimo has ${coins} coins`}>
            <span className="nimo-coin-symbol" aria-hidden="true" />
            <span className="nimo-coin-amount">{coins===undefined?"—":coins.toLocaleString()}</span>
            <span className="nimo-coin-label">coins</span>
          </div>
        </div>}
      <div className="nimo-game-stage">
        <IsometricWorld wearsMiningHelmet={data?.vending?.miningHelmetEquipped===true} inventory={<WorldInventory fruits={fruitItems} supplies={supplyItems} flowers={flowerItems} capacity={inventoryCapacity}/>} position={data?.position ?? null} visited={data?.environmentMemory?.visited} seenTiles={data?.environmentMemory?.seen} inspected={data?.environmentMemory?.inspected} journey={data?.offline ? undefined : data?.journey} fruitTrees={data?.food?.trees} plots={data?.garden?.plots} flowers={data?.wildflowers?.patches} lastRestedAt={data?.world?.state?.lastRestedAt} sleeping={data.scheduledAsleep===true||data.autonomousEnabled===false}
          galleryWall={data.galleryWall} onInitialFrame={onMapReady} discoveryMarker={data.discoveryMarker} showMapDiagnostics={isOwner} renderActivity={moving=><GardenActivityPill label={moving?"Nimo is walking":activityLabel}
            activityLive={activityLive} now={clock} events={data.events} journalEvents={journalEvents}
            savedMilestone={data.gardenMilestone} markerApprovedAt={data.discoveryMarker?.approvedAt} offline={data.offline}/>} selectedObjectId={selection?.id} onSelectObject={(id,context)=>setSelection({id,view:context?"menu":id===GALLERY_WALL_ID?"exhibition":"card"})}
          objectCard={selection&&<WorldObjectCard data={data} selection={selection} artDemo={artDemo?{paper:demoPaper,brush:demoBrush,onPaper:setDemoPaper,onBrush:setDemoBrush}:undefined}
            onView={view=>setSelection({...selection,view})} onClose={()=>setSelection(null)}/>} />
      </div>
  </>;
}
