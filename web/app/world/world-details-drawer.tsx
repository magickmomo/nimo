"use client";

import type {Snapshot} from "./world-snapshot";

export default function WorldDetailsDrawer({data,selectedObjectId,onClose}:{
  data:Snapshot; selectedObjectId:string|null; onClose:()=>void;
}) {
  if(!selectedObjectId)return null;
  const selectedObject = data?.objects?.find(o=>o.id===selectedObjectId);
  const selectedFood = data?.food?.trees.find(t=>t.id===selectedObjectId);
  return (
      <aside className="world-detail-drawer" aria-label="Object details">
        <div className="world-detail-drawer-heading"><strong>Object details</strong><button type="button" onClick={onClose}>Close</button></div>
      <details className="world-card world-object-memory world-secondary-panel" open key={selectedObjectId}>
        <summary>Object details {selectedObject ? `· ${selectedObject.label || selectedObject.id}` : "· select an object on the map"}</summary>
        {selectedObject ? <>
          <h3>{selectedObject.label || selectedObject.kind} <small>({selectedObject.x+1}, {selectedObject.y+1})</small></h3>
          <p className="meta">Environment ID: <code>{selectedObject.id}</code> · {selectedObject.inspectionCount} recorded observations</p>
          {selectedObject.id === data?.vending?.machineId && data.vending.inspected && <div className="world-vending-items">
            <p><strong>Machine balance:</strong> {data.vending.coins} coins</p>
            <ul>{data.vending.items.map(item=><li key={item.id}>{item.label} · {item.price} coins · {item.available?"Available":"Coming soon"} · {item.description}</li>)}</ul>
          </div>}
          {selectedFood&&<p><strong>Last observed fruit:</strong> {selectedFood.seen_fruit??"Not inspected since fruit was introduced"}
            {selectedFood.seen_fruit&&` · ${selectedFood.last_seen_stock??"?"} fruit last seen`}
            {selectedFood.last_inspected_at&&<small> (observed {new Date(selectedFood.last_inspected_at).toLocaleString()}; stock may have changed)</small>}
          </p>}
          <p><strong>Nimo's label:</strong> {selectedObject.label || "Not named yet"}</p>
          <p><strong>Nimo's note:</strong> {selectedObject.note || "No personal note yet"}</p>
          <p><strong>Last comparison:</strong> {selectedObject.latestComparison || "No post-migration inspection yet"}</p>
          {selectedObject.observations.length ? <ol className="world-observation-list">
            {selectedObject.observations.slice(0,15).map(observation=>(
              <li key={observation.id}>
                <time dateTime={observation.at}>{new Date(observation.at).toLocaleString()}</time>
                <strong>{observation.comparison}</strong>
                {observation.changedProperties.length>0 && <span>Changed: {observation.changedProperties.join(", ")}</span>}
                <p>{observation.properties.appearance}</p>
              </li>
            ))}
          </ol> : <p className="meta">Nimo has not recorded a structured inspection of this object yet.</p>}
          <p className="meta">Environment properties are verified; labels and notes are Nimo's own interpretation.</p>
        </> : <p className="meta">Click an object in Nimo’s Garden to see his saved observations, labels and notes.</p>}
      </details>
      </aside>
  );
}
