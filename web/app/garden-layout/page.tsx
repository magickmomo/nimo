"use client";

import Link from "next/link";
import {useState} from "react";
import IsometricWorld from "../world/isometric-world";
import "../world/world.css";
import "./garden-layout.css";
import {CONCEPT_FLOWERS,CONCEPT_OBJECTS,CONCEPT_PLOTS,CONCEPT_POSITION,CONCEPT_ZONES,PATH_TILES} from "./layout-concept";
import {toggleGardenRenderer,useGardenRendererChoice} from "../world/use-garden-renderer-choice";

const names:Record<string,string>={store:"Garden shop",well:"Well",oracle:"Oracle",machine:"Vending machine",
  garden_nook:"Garden bench",gallery_wall:"Gallery wall",tree:"Orchard tree",plot:"Allotment",rock:"Rock",shrub:"Shrub"};
const plots=CONCEPT_PLOTS.map(o=>({id:o.id,stage:"empty"}));

export default function GardenLayoutPreview(){
  const [selected,setSelected]=useState<string|null>(null);
  const three=useGardenRendererChoice();
  const object=CONCEPT_OBJECTS.find(o=>o.id===selected);
  return <main className="garden-layout-preview">
    <header>
      <div><p>LAYOUT PREVIEW · 16 × 16</p><h1>Nimo’s Garden</h1></div>
      <button type="button" aria-pressed={three} onClick={toggleGardenRenderer}>{three?"3D view":"Original map"}</button>
    </header>
    <section className="garden-layout-stage" aria-label="Proposed garden">
      <IsometricWorld layoutPreview position={CONCEPT_POSITION} plots={plots} flowers={CONCEPT_FLOWERS}
        selectedObjectId={selected} onSelectObject={setSelected}
        objectCard={object&&<aside className="layout-label" aria-live="polite">{names[object.kind]} <button type="button" onClick={()=>setSelected(null)} aria-label="Close layout label">×</button></aside>}/>
    </section>
    <footer>
      <p>Layout test only. Nimo is shown for scale; the live garden is unchanged.</p>
      <details><summary>Tile coordinates · {PATH_TILES.size} gravel tiles</summary>
        <dl>{CONCEPT_ZONES.map(zone=><div key={zone.name}><dt>{zone.name}</dt><dd>({zone.x}, {zone.y}) · {zone.width}×{zone.depth}</dd></div>)}</dl>
        <p>Coordinates start at (0, 0). Footprints show reserved space.</p>
      </details>
      <Link href="/world">Back to the live garden</Link>
    </footer>
  </main>;
}
