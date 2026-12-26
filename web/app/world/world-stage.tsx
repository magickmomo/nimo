"use client";

import {GALLERY_WALL_ID} from "../../../shared/world-model/gallery-wall";
import {useState} from "react";
import WorldObjectCard, {type ObjectView} from "./world-object-card";
import ExpandedGarden from "./expanded-garden";
import IsometricWorld from "./isometric-world";
import WorldInventory from "./world-inventory";
import WorldIntentions from "./world-intentions";
import {worldActivityLabel} from "./world-activity-status";
import GardenActivityPill from "./garden-activity-pill";
import type {WorldEvent} from "../../lib/world";
import {getBudgetPause,type Snapshot} from "./world-snapshot";

export default function WorldStage({data,isOwner,clock,activityLive,onMapReady,journalEvents}:{
  data:Snapshot; isOwner:boolean; clock:number; activityLive:boolean; onMapReady:()=>void; journalEvents:readonly WorldEvent[];
}) {
  const [overview,setOverview]=useState(false);
  const outside=Boolean(data.position&&(data.position.x>=16||data.position.y>=16));
  const [selection,setSelection]=useState<{id:string;view:ObjectView}|null>(null);
  const state = data?.world.state;
  const budgetBenchRest=getBudgetPause(state).pause?.benchRest==="seated";
  const fruitItems=data?.food?.inventory??[];
  const supplyItems=data?.garden?.inventory??[];
  const flowerItems=data?.wildflowers?.inventory??[];
  const inventoryCapacity=data?.garden?.capacity??data?.food?.capacity??9;
  const coins=data?.garden?.coins??data?.vending?.coins;
  const rest=data.activeRest;
  const activeRest=!data.offline&&!data.scheduledAsleep&&data.autonomousEnabled!==false&&rest&&Date.parse(rest.until)>clock?rest:undefined;
  const activityLabel=worldActivityLabel({
    events:data.events??[],now:clock,lastTick:state.lastTick,offline:data.offline,
    asleep:data.scheduledAsleep,paused:data.autonomousEnabled===false,budgetBenchRest,activeRest,
  });
  const meters = state ? [
    { label: "Fullness", value: 1 - (state.emotions.hunger ?? 0.15), tone: "fullness", inactive:false },
    ...(typeof data.curiosity==="number"&&!data.offline ? [{ label: "Curiosity", value: data.curiosity, tone: "curiosity", inactive:false }] : []),
    ...(typeof data.energy==="number"&&!data.offline ? [{ label: "Energy", value: data.energy, tone: "energy", inactive:false }] : []),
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
                      aria-label={item.label} aria-valuenow={Math.round(value * 100)}
                      aria-valuemin={0} aria-valuemax={100}>
                      <div className={`world-status-fill ${item.tone}`}
                        style={{ width: `${value * 100}%` }} />
                    </div>
                  </div>
                );
              })}
              <WorldIntentions goal={state.currentGoal} hourly={isOwner&&!data.offline?data.hourlyIntention:undefined} isOwner={isOwner} offline={data.offline} clock={clock}/>
          </section>
          <div className="nimo-coin-counter" role="status" aria-label={coins===undefined?"Coin balance unavailable":`Nimo has ${coins} coins`}>
            <span className="nimo-coin-symbol" aria-hidden="true" />
            <span className="nimo-coin-amount">{coins===undefined?"—":coins.toLocaleString()}</span>
            <span className="nimo-coin-label">coins</span>
          </div>
        </div>}
      <div className="nimo-game-stage">
        {data.land?.length&&!outside&&<button type="button" className="world-panel-button" style={{position:"absolute",top:8,right:8,zIndex:10}} onClick={()=>setOverview(v=>!v)}>{overview?"Garden view":"Land overview"}</button>}
        {data.land?.length&&(outside||overview)?<><ExpandedGarden data={data} onReady={onMapReady}/><WorldInventory fruits={fruitItems} supplies={supplyItems} flowers={flowerItems} capacity={inventoryCapacity}/></>:<IsometricWorld thinking={activityLabel==="Nimo is thinking"} wearsMiningHelmet={data?.vending?.miningHelmetEquipped===true} inventory={<WorldInventory fruits={fruitItems} supplies={supplyItems} flowers={flowerItems} capacity={inventoryCapacity}/>} position={data?.position ?? null} visited={data?.environmentMemory?.visited} seenTiles={data?.environmentMemory?.seen} inspected={data?.environmentMemory?.inspected} journey={data?.offline ? undefined : data?.journey} fruitTrees={data?.food?.trees} plots={data?.garden?.plots} flowers={data?.wildflowers?.patches} lastRestedAt={state?.lastRestedAt} interactionLook={data.offline?undefined:state?.interactionLook} restUntil={activeRest?.atNook?activeRest.until:undefined} groundRest={Boolean(activeRest&&!activeRest.atNook)} budgetBenchRest={budgetBenchRest} sleeping={data.scheduledAsleep===true||(!budgetBenchRest&&data.autonomousEnabled===false)}
          galleryWall={data.galleryWall} onInitialFrame={onMapReady} discoveryMarker={data.discoveryMarker} showMapDiagnostics={isOwner} renderActivity={moving=><GardenActivityPill label={moving?"Nimo is walking":activityLabel}
            activityLive={activityLive} now={clock} events={data.events} journalEvents={journalEvents}
            savedMilestone={data.gardenMilestone} markerApprovedAt={data.discoveryMarker?.approvedAt} offline={data.offline}/>} selectedObjectId={selection?.id} onSelectObject={(id,context)=>setSelection({id,view:context?"menu":id===GALLERY_WALL_ID?"exhibition":"card"})}
          objectCard={selection&&<WorldObjectCard data={data} isOwner={isOwner} selection={selection}
            onView={view=>setSelection({...selection,view})} onClose={()=>setSelection(null)}/>} />}
      </div>
  </>;
}
