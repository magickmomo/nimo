"use client";

import IsometricWorld from "./isometric-world";
import WorldInventory from "./world-inventory";
import type {Snapshot} from "./world-snapshot";

export default function WorldStage({data,isOwner,selectedObjectId,onSelectObject}:{
  data:Snapshot; isOwner:boolean; selectedObjectId:string|null; onSelectObject:(id:string)=>void;
}) {
  const state = data?.world.state;
  const fruitItems=data?.food?.inventory??[];
  const supplyItems=data?.garden?.inventory??[];
  const flowerItems=data?.wildflowers?.inventory??[];
  const inventoryCapacity=data?.garden?.capacity??data?.food?.capacity??9;
  const coins=data?.garden?.coins??data?.vending?.coins;
  // Journal thoughts describe actual selected actions, unlike the technical trace,
  // which is dominated by internal model-decision steps.
  const recentActionToasts = (data?.events ?? [])
    .filter(event => event.kind === "thought" && ["ACT","THINK","OBSERVE","REMEMBER"].includes(event.action ?? ""))
    .slice(0,4)
    .map(event => ({
      id:event.id,started_at:event.created_at,kind:event.action ?? "ACT",
      status:"completed",detail:event.content,result:null,
    }));
  const meters = state ? [
    { label: "Fullness", value: 1 - (state.emotions.hunger ?? 0.15), tone: "fullness", inactive:false },
    { label: "Curiosity", value: state.emotions.curiosity ?? 0.35, tone: "curiosity", inactive:false },
    { label: "Energy", value: 1, tone: "energy", inactive:false },
  ] : [];
  return <>
        {state && <section className="world-status-strip world-floating-meters" aria-label="Nimo's internal state">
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
        </section>}
      <div className="nimo-game-stage">
        <div className="nimo-coin-counter" role="status" aria-label={coins===undefined?"Coin balance unavailable":`Nimo has ${coins} coins`}>
          <span className="nimo-coin-symbol" aria-hidden="true" />
          <span className="nimo-coin-amount">{coins===undefined?"—":coins.toLocaleString()}</span>
          <span className="nimo-coin-label">coins</span>
        </div>
        <IsometricWorld inventory={<WorldInventory fruits={fruitItems} supplies={supplyItems} flowers={flowerItems} capacity={inventoryCapacity}/>} position={data?.position ?? null} visited={data?.environmentMemory?.visited} seenTiles={data?.environmentMemory?.seen} inspected={data?.environmentMemory?.inspected} journey={data?.offline ? undefined : data?.journey} plots={data?.garden?.plots} flowers={data?.wildflowers?.patches} lastRestedAt={data?.world?.state?.lastRestedAt} sleeping={data?.autonomousEnabled===false}
          actionTrace={isOwner ? recentActionToasts : []} showActionToasts={isOwner} selectedObjectId={selectedObjectId} onSelectObject={onSelectObject} />
      </div>
  </>;
}
