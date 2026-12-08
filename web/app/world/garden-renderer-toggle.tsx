"use client";

import {toggleGardenRenderer,useGardenRendererChoice} from "./use-garden-renderer-choice";

export default function GardenRendererToggle(){
  const active=useGardenRendererChoice();
  return <button type="button" className="site-owner-link garden-renderer-toggle"
    aria-pressed={active} onClick={toggleGardenRenderer}>3D view</button>;
}
