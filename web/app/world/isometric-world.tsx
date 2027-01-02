"use client";
import {itemDefinition} from "../../../shared/world-model/item-registry";
import type {GroundItem} from "../../../shared/world-model/physical-items";
import {TREE_SPECIES,type PlantContainer} from "../../../shared/world-model/plant-species";

import {interactionHeading,nimoHeading} from "./nimo-animation";

import type {InteractionLook} from "../../../shared/world-model/world";
import type {GalleryArtwork} from "../../../shared/world-model/gallery-wall";
import {TerminalSprite} from "./terminal-sprite";
import {GalleryWallSprite} from "./gallery-wall-view";
import {usesThreeRenderer} from "../../lib/garden-renderer";
import {DISCOVERY_MARKER_ID,type DiscoveryMarker} from "../../../shared/world-model/discovery-marker";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {eligibleJourneyReplay,movementFrame,type TimelineJourney,type JourneyReplay,REST_POSE_MS} from "../../lib/movement-timeline";
import { WORLD_SIZE as SIZE, WORLD_OBJECTS as objects, START_POSITION, withinOracleInteractionArea, type Point, type SceneryKind as ObjectKind } from "../../lib/world-map";

import {ALLOTMENT_CROPS,allotmentLabel,type AllotmentCrop} from "../../../shared/world-model/allotment-crops";
import {useWorldCamera} from "./use-world-camera";
import {DEFAULT_LOCKED_PALETTE,lockedTerrainStyle} from "./locked-terrain";
import {useThreeWorld} from "./use-three-world";
import {useMapTileHover} from "./use-map-tile-hover";
import {MAP_HOVER_BLUE} from "./map-hover-color";
import {shopDisplayCenter, shopDisplayCorners, SHOP_ID} from "./three-shop-placement";
import {BENCH_DEPTH,BENCH_ID,BENCH_WIDTH,ORACLE_ID,benchCenter,benchDisplayPoint,gardenTreeFruit,oracleDisplayCenter} from "./three-garden-placement";
import "./three-world.css";
import GardenMinimap from "./garden-minimap";
import {gardenObjectName} from "./garden-object-names";

const HW = 29;
const HH = 16;
const ORIGIN_X = SIZE * HW + 20;
const ORIGIN_Y = 80;
const BASE_WIDTH = SIZE * HW * 2 + 40;
const BASE_HEIGHT = SIZE * HH * 2 + 120;
const MAP_PROJECTION={halfTileWidth:HW,halfTileHeight:HH,originX:ORIGIN_X,originY:ORIGIN_Y,width:BASE_WIDTH,height:BASE_HEIGHT};
const nook = objects.find(object=>object.id==="garden_nook_001");
// Stable, coordinate-derived texture variation. No changing textures on refresh.
const noise = (x: number, y: number, seed = 0) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
};
const tiles = Array.from({ length: SIZE * SIZE }, (_, i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) }));
const project = (p: Point) => ({ x: ORIGIN_X + (p.x - p.y) * HW, y: ORIGIN_Y + (p.x + p.y) * HH });

function GardenNook({withNimo=false,helmet=false,sleeping=false,thinking=false}:{withNimo?:boolean;helmet?:boolean;sleeping?:boolean;thinking?:boolean}) {
 return <g aria-label="Quiet garden nook with wooden bench">
  <ellipse cy="4" rx="26" ry="11" fill="#4b7957" opacity=".18"/>
  <path d="M-24 3 q-4 -8 -1 -16 M24 3 q4 -7 1 -14 M-19 4 q-5 -8 -9 -5 M19 4 q4 -9 10 -7"
   stroke="#5d9760" strokeWidth="2" fill="none" strokeLinecap="round"/>
  <circle cx="-26" cy="-13" r="2.3" fill="#edd4b6"/><circle cx="27" cy="-12" r="2" fill="#e6c5dc"/>
  <path d="M-19 -4 L-19 -18 L19 -18 L19 -4" fill="#a5784f" stroke="#76563e" strokeWidth="3" strokeLinejoin="round"/>
  <rect x="-23" y="-21" width="46" height="8" rx="2.5" fill="#b78b5b" stroke="#73583f" strokeWidth="1.5"/>
  <path d="M-18 -18 H18 M-20 -6 H20" stroke="#d3aa76" strokeWidth="1.5"/>
  <rect x="-24" y="-7" width="48" height="6" rx="2" fill="#bb905e" stroke="#71553e" strokeWidth="1.5"/>
  <path d="M-17 0 V7 M17 0 V7" stroke="#71553e" strokeWidth="3" strokeLinecap="round"/>
  {withNimo&&<g data-three-seated={sleeping?"bench-sleep":"bench-rest"} data-three-nimo-helmet={helmet||undefined} data-three-nimo-thinking={thinking||undefined} transform="translate(0 -10)"><SeatedCharacter helmet={helmet} sleeping={sleeping} thinking={thinking}/></g>}
 </g>;
}
function Scenery({ kind, stage, crop, oracleActive=false }: { kind: ObjectKind; stage?:string; crop?:AllotmentCrop; oracleActive?:boolean }) {
  if(kind==="terminal")return <TerminalSprite/>;
  if(kind==="garden_nook")return <GardenNook/>;
  if(kind==="oracle")return (
    <g aria-label="Ancient Oracle monument" className={oracleActive?"nimo-oracle-awakened":undefined}>
      <ellipse cx="20" cy="5" rx="47" ry="19" fill="#102f35" opacity=".43"/>
      <path d="M-30 -9 L-33 -21 L-26 -81 L-13 -106 L1 -99 L13 -104 L28 -77 L34 -19 L27 -8 Z"
        fill="#657b78" stroke="#2c454b" strokeWidth="4"/>
      <path d="M-30 -20 L-41 -38 L-38 -81 L-25 -103 L-17 -95 L-23 -55 L-17 -19Z"
        fill="#83948a" stroke="#354f50" strokeWidth="3"/>
      <path d="M28 -20 L42 -34 L39 -80 L27 -102 L18 -91 L24 -52 L17 -17Z"
        fill="#435f62" stroke="#30494c" strokeWidth="3"/>
      <path d="M-17 -86 L-7 -99 L10 -99 L20 -86 L13 -56 L-12 -56Z"
        fill="#30484d" stroke="#a2b1a4" strokeWidth="2"/>
      <path d="M-9 -79 Q0 -84 9 -79 L6 -68 L-6 -68Z" fill="#8ce0d5" className="nimo-oracle-glow"/>
      <path d="M-12 -53 L-6 -41 L-12 -30 M12 -53 L6 -41 L12 -30 M0 -52 V-20"
        fill="none" stroke="#a1e4d8" strokeWidth="2.5" strokeLinecap="round" className="nimo-oracle-glow"/>
      <path d="M-35 -8 L34 -8 L43 2 L-43 2Z" fill="#667a70" stroke="#304d4c" strokeWidth="3"/>
      <path d="M-35 -32 L-27 -36 M25 -40 L34 -45" stroke="#8fa68b" strokeWidth="5" strokeLinecap="round"/>
      <path d="M-22 -60 Q-31 -59 -35 -48 M24 -60 Q31 -55 33 -44" fill="none" stroke="#68846e" strokeWidth="4"/>
    </g>
  );
  if (kind === "tree") return (
    <g>
      <ellipse cx="2" cy="4" rx="21" ry="9" fill="#142d22" opacity=".3" />
      <path d="M-5 -2 L-4 -31 L5 -31 L5 -2 Z" fill="#75553c" stroke="#523d30" strokeWidth="2" />
      <path d="M0 -65 C-16 -64 -24 -50 -20 -38 C-30 -28 -15 -16 0 -20 C16 -14 30 -28 22 -40 C27 -54 14 -67 0 -65Z" fill="#346f4c" stroke="#244f39" strokeWidth="3" />
      <path d="M-15 -44 C-14 -58 -3 -61 7 -58" fill="none" stroke="#65a476" strokeWidth="5" strokeLinecap="round" opacity=".8" />
      <path d="M-17 -38 Q-20 -28 -9 -24 M9 -59 Q20 -53 19 -43" fill="none" stroke="#24563e" strokeWidth="4" opacity=".6"/>
      <ellipse cx="11" cy="-31" rx="9" ry="5" fill="#47865c" opacity=".42"/>
      <circle cx="-9" cy="-50" r="3" fill="#82b78a" opacity=".42"/>
    </g>
  );
  if (kind === "plot") return <g aria-label={stage&&stage!=="empty"?`${allotmentLabel(crop??"turnip")} plot: ${stage}`:"Empty allotment plot"}><ellipse cy="0" rx="25" ry="11" fill="#61422d" stroke="#a57847" strokeWidth="2"/><path d="M-18 0 L-8 -5 M-4 5 L6 -2 M10 5 L19 -3" stroke="#a98458" strokeWidth="2" opacity=".8"/>{stage&&stage!=="empty"&&<g><path d="M0 -4 Q-7 -18 -13 -14 Q-13 -7 0 -4 M0 -4 Q4 -22 13 -18 Q14 -10 0 -4" fill={stage==="ready"?"#70b652":"#8ab477"} stroke="#426d3d" strokeWidth="1.5"/><path d="M0 -4 V-17" stroke="#47633c" strokeWidth="2"/>{stage==="ready"&&<ellipse cy="-2" rx="7" ry="5" fill={crop&&crop!=="turnip"?ALLOTMENT_CROPS[crop].color:"#deb997"}/>}</g>}</g>;
  if (kind === "well") return <g><ellipse cy="3" rx="23" ry="11" fill="#344c52" opacity=".3"/><path d="M-17 -15 L-17 0 Q0 15 17 0 L17 -15" fill="#8c938d" stroke="#4d615c" strokeWidth="2"/><ellipse cy="-15" rx="17" ry="8" fill="#70b7bc" stroke="#bfc7b6" strokeWidth="5"/>
      <ellipse className="nimo-water-ripple" cy="-15" rx="9" ry="3" fill="none" stroke="#d1ede3" strokeWidth="1.4" opacity=".6"/><path d="M-16 -20 V-43 M16 -20 V-43 M-20 -43 H20" stroke="#685540" strokeWidth="5"/></g>;
  if (kind === "store") return <g><ellipse cy="2" rx="26" ry="10" fill="#152c24" opacity=".3"/><rect x="-22" y="-38" width="44" height="38" fill="#d7b78c" stroke="#7c5f48" strokeWidth="2"/><path d="M-29 -38 L0 -61 L29 -38Z" fill="#a9684f" stroke="#67473c" strokeWidth="3"/><rect x="-7" y="-25" width="14" height="25" fill="#6f8878"/><rect x="-19" y="-29" width="9" height="10" fill="#9bc4ca"/></g>;
  if (kind === "machine") return (
    <g>
      <ellipse cy="4" rx="17" ry="7" fill="#142b2c" opacity=".3"/>
      <rect x="-16" y="-49" width="32" height="48" rx="3" fill="#546e7a" stroke="#273d48" strokeWidth="2"/>
      <rect x="-11" y="-43" width="17" height="24" rx="1" fill="#213d4a" stroke="#9dd9c6" strokeWidth="1.5"/>
      <rect x="9" y="-41" width="4" height="12" rx="1" fill="#e6d39c"/>
      <rect x="-10" y="-14" width="20" height="6" rx="1" fill="#172d37"/>
      <rect x="-8" y="-39" width="4" height="7" rx="1" fill="#d9c8a1"/>
      <rect x="0" y="-39" width="4" height="7" rx="1" fill="#a8c49a"/>
      <rect x="-8" y="-30" width="4" height="7" rx="1" fill="#d9b0b0"/>
    </g>
  );
  if (kind === "rock") return (
    <g>
      <ellipse cx="2" cy="2" rx="18" ry="7" fill="#30413a" opacity=".2" />
      <path d="M-17 -2 L-11 -18 L6 -22 L18 -10 L14 1 L-4 5Z" fill="#879894" stroke="#566e69" strokeWidth="2.5" />
      <path d="M-11 -18 L6 -22 L3 -6 L-4 5 L-17 -2Z" fill="#b7c4bb" opacity=".8" />
      <path d="M6 -22 L18 -10 L14 1 L-4 5 L3 -6Z" fill="#627d76" opacity=".46"/>
      <path d="M-8 -13 L-2 -16" stroke="#e1e5d7" strokeWidth="2" strokeLinecap="round" opacity=".7"/>
    </g>
  );
  return (
    <g>
      <ellipse cy="2" rx="16" ry="7" fill="#34583b" opacity=".2" />
      <circle cx="-9" cy="-7" r="10" fill="#427d48" />
      <circle cx="8" cy="-10" r="12" fill="#4e9257" />
      <circle cx="0" cy="-17" r="11" fill="#66a666" />
    </g>
  );
}

function Wildflowers({blooms}:{blooms:number}) {
 // Small natural ground cover; sparse blooms leave grass visible around it.
 const stems=[{x:-13,y:-4,c:"#f5d3b6"},{x:2,y:-10,c:"#d6b4e4"},{x:14,y:-2,c:"#f5e6a6"}];
 return <g aria-label={"Wildflower patch with "+blooms+" blooms"}>
  <ellipse cx="0" cy="3" rx="22" ry="8" fill="#305839" opacity=".15"/>
  <path d="M-21 3 l-4 -6 M-8 7 l-2 -8 M9 6 l5 -7 M19 5 l2 -6"
   fill="none" stroke="#608e53" strokeWidth="1.6" strokeLinecap="round"/>
  {stems.slice(0,blooms).map((stem,i)=><g key={i}>
   <path d={`M${stem.x} 2 Q${stem.x-3} -4 ${stem.x} ${stem.y}`}
    stroke="#477b4a" strokeWidth="1.7" fill="none" strokeLinecap="round"/>
   <path d={`M${stem.x} -1 q-6 -5 -7 0 M${stem.x} -4 q5 -5 6 -1`}
    fill="#77a86d" stroke="#56824f" strokeWidth=".7"/>
   {Array.from({length:5},(_,j)=><ellipse key={j}
    cx={stem.x+Math.cos(j*Math.PI*2/5)*4}
    cy={stem.y+Math.sin(j*Math.PI*2/5)*4}
    rx="2.3" ry="3" transform={`rotate(${j*72} ${stem.x+Math.cos(j*Math.PI*2/5)*4} ${stem.y+Math.sin(j*Math.PI*2/5)*4})`}
    fill={stem.c} stroke="#987b8a" strokeWidth=".35"/>)}
   <circle cx={stem.x} cy={stem.y} r="1.8" fill="#e5b75e"/>
  </g>)}
 </g>;
}

function HelmetSprite(){
 return <g aria-hidden="true" fill="#83a891" stroke="#536d5c" strokeWidth="1.2">
  <path d="M-12 -36 Q-11 -47 0 -47 Q11 -47 12 -36 Z"/>
  <rect x="-14" y="-38" width="28" height="3.5" rx="1.7" fill="#8d6445" stroke="#6c573d"/>
  <circle cy="-40" r="3.8" fill="#b68b50" stroke="#7f5b36"/>
  <circle cy="-40" r="2.35" fill="#fff1bd" stroke="none"/>
 </g>;
}

function ThoughtMark(){
 return <g transform="translate(9 -51)" aria-hidden="true">
  <g fill="#ffefcb" stroke="#554659" strokeWidth="1"><rect x="2" width="28" height="16" rx="8"/><circle cx="4" cy="19" r="2"/><circle cy="24" r="1.1"/></g>
  <path d="M10 8h.1m5.9 0h.1m5.9 0h.1" fill="none" stroke="#665573" strokeWidth="2.15" strokeLinecap="round"/>
 </g>;
}

function SeatedCharacter({helmet=false,sleeping=false,thinking=false,ground=false}:{helmet?:boolean;sleeping?:boolean;thinking?:boolean;ground?:boolean}){
 return <g className="nimo-character-seated" aria-label={ground?"Nimo resting quietly":sleeping?"Nimo asleep on the bench":"Nimo sitting quietly on the bench"}>
  <ellipse cy="-2" rx="10" ry="4" fill="#33463d" opacity=".17"/>
  <path d="M-8 -10 L-10 -1 H-3 M8 -10 L10 -1 H3" fill="none" stroke="#514964" strokeWidth="4" strokeLinecap="round"/>
  <rect x="-12" y="-33" width="24" height="24" rx="9" fill="#f5e8c7" stroke="#534762" strokeWidth="2.5"/>
  <rect x="-9" y="-28" width="18" height="12" rx="4" fill="#38354e"/>
  {sleeping?<path d="M-6 -22 Q-3 -19 0 -22 M2 -22 Q5 -19 8 -22" stroke="#f6e5a6" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
    :<g className="nimo-awake-eyes" fill="#f6e5a6"><circle cx="-4" cy="-22" r="1.7"/><circle cx="5" cy="-22" r="1.7"/></g>}
  {!sleeping&&thinking&&<ThoughtMark/>}
  <path d="M-7 -10 L-8 -1 M7 -10 L8 -1" stroke="#534762" strokeWidth="3" strokeLinecap="round"/>
  {helmet&&<g transform="translate(0 4)"><HelmetSprite/></g>}
  {sleeping&&<g className="nimo-sleep-z" fill="#fff2c9" stroke="#514964" strokeWidth=".45" paintOrder="stroke">
    <text x="14" y="-31" fontSize="8">z</text><text x="20" y="-39" fontSize="10">z</text><text x="26" y="-49" fontSize="12">z</text>
  </g>}
 </g>;
}
function Character({sleeping=false,oracleActive=false,walking=false,legSwing=0,bodyBob=0,helmet=false,thinking=false}: {helmet?:boolean;sleeping?:boolean;thinking?:boolean;oracleActive?:boolean;walking?:boolean;legSwing?:number;bodyBob?:number}) {
  return (
    <g className={sleeping?"nimo-character-sleeping":walking?"nimo-character-walking":"nimo-character-awake"} style={walking?{transform:`translateY(${-bodyBob}px)`}:undefined}>
      {oracleActive && <g className="nimo-oracle-character-halo" aria-hidden="true">
        <ellipse cy="4" rx="24" ry="11" fill="#9de9d7" opacity=".24"/>
        <ellipse cy="4" rx="21" ry="9" fill="none" stroke="#a7fff0" strokeWidth="2"/>
      </g>}
      <ellipse cy="6" rx="16" ry="6" fill="#273f36" opacity=".36"/>
      <g className="nimo-walking-legs"><path className="nimo-walking-leg-left" style={{transform:`rotate(${legSwing}deg)`,transformOrigin:"-9px -10px"}} d="M-9 -10 L-11 2" stroke="#5b4e70" strokeWidth="5" strokeLinecap="round"/><path className="nimo-walking-leg-right" style={{transform:`rotate(${-legSwing}deg)`,transformOrigin:"9px -10px"}} d="M9 -10 L11 2" stroke="#5b4e70" strokeWidth="5" strokeLinecap="round"/></g>
      <rect x="-13" y="-37" width="26" height="32" rx="10" fill="#f5e8c7" stroke="#534762" strokeWidth="3"/>
      <rect x="-10" y="-31" width="20" height="14" rx="5" fill="#38354e"/>
      {sleeping ? <g className="nimo-sleep-face"><path d="M-7 -24 Q-4 -21 -1 -24 M2 -24 Q5 -21 8 -24" stroke="#f6e5a6" strokeWidth="2" fill="none" strokeLinecap="round"/><text x="16" y="-37" fill="#e7ede4" fontSize="11" className="nimo-sleep-z">z</text></g> : <g className="nimo-awake-eyes"><circle cx="-4" cy="-24" r="2" fill="#f6e5a6"/><circle cx="5" cy="-24" r="2" fill="#f6e5a6"/></g>}
      {helmet&&<HelmetSprite/>}
      {!sleeping&&!walking&&thinking&&<ThoughtMark/>}
      <path d="M-6 -5 L-6 3 M6 -5 L6 3" stroke="#534762" strokeWidth="4" strokeLinecap="round"/>
    </g>
  );
}

function GroundLayer({revision,children}:{revision?:string;children:ReactNode}){
  return revision===undefined?<>{children}</>:<g data-three-ground={revision}>{children}</g>;
}

export type JourneyView = TimelineJourney;
export default function IsometricWorld({ position, visited = [], seenTiles = [], inspected = [], journey, fruitTrees=[], plots=[], flowers, groundItems=[], pots=[], discoveryMarker, galleryWall, sleeping=false, thinking=false, wearsMiningHelmet=false, lastRestedAt=null, interactionLook, restUntil, groundRest=false, budgetBenchRest=false, renderActivity, showMapDiagnostics=false, selectedObjectId, onSelectObject, inventory, objectCard,onInitialFrame }: {
  onInitialFrame?:()=>void;
  inventory?: ReactNode; objectCard?: ReactNode; discoveryMarker?:DiscoveryMarker|null;
  showMapDiagnostics?: boolean;
  galleryWall?:GalleryArtwork|null;
  wearsMiningHelmet?:boolean;
  position: Point | null; visited?: Point[]; seenTiles?: Point[]; inspected?: (Point & { kind: string })[];
  journey?: JourneyView; fruitTrees?:readonly {id:string;seen_fruit:string|null}[]; plots?:{id:string;x:number;y:number;stage:string;crop?:AllotmentCrop}[]; flowers?:{id:string;x:number;y:number;blooms:number}[]; groundItems?:readonly GroundItem[]; pots?:readonly PlantContainer[]; sleeping?:boolean; thinking?:boolean; lastRestedAt?:string|null; interactionLook?:InteractionLook; restUntil?:string; groundRest?:boolean; budgetBenchRest?:boolean; renderActivity?:(moving:boolean)=>ReactNode; selectedObjectId?: string | null; onSelectObject?: (id:string,context?:boolean)=>void;
}) {
  const [inventoryOpen,setInventoryOpen]=useState(false);
  const press=useRef<{x:number;y:number;timer?:number;opened:boolean}|null>(null);
  const stopPress=()=>{if(press.current?.timer!==undefined)window.clearTimeout(press.current.timer);};
  useEffect(()=>()=>{if(press.current?.timer!==undefined)window.clearTimeout(press.current.timer);},[]);
  const canvasRef=useRef<SVGSVGElement>(null);
  const three=useThreeWorld(canvasRef,MAP_PROJECTION);
  useEffect(()=>{
    if(!onInitialFrame)return;
    // A 3D deep link can hydrate as SVG before its client preference is read.
    if(usesThreeRenderer(window.location.search)&&
      (!three.active||three.status==="loading"))return;
    onInitialFrame();
  },[onInitialFrame,three.active,three.status]);
  const popupRef=useRef<HTMLDivElement>(null);
  const [popupPosition,setPopupPosition]=useState({left:0,top:0});
  useEffect(()=>{
    if(!inventoryOpen)return;
    const close=(event:KeyboardEvent)=>{if(event.key==="Escape")setInventoryOpen(false);};
    const outside=(event:PointerEvent)=>{
      const target=event.target;
      if(target instanceof Element&&!target.closest("[data-nimo-inventory-trigger],.nimo-inventory-popup"))setInventoryOpen(false);
    };
    document.addEventListener("keydown",close);
    document.addEventListener("pointerdown",outside);
    return()=>{document.removeEventListener("keydown",close);document.removeEventListener("pointerdown",outside);};
  },[inventoryOpen]);
  const [clock, setClock] = useState(() => Date.now());
  const [showGrid, setShowGrid] = useState(false);
  const [reducedMotion,setReducedMotion]=useState(false);
  useEffect(()=>{
    const query=window.matchMedia("(prefers-reduced-motion: reduce)");
    const update=()=>setReducedMotion(query.matches);
    update();
    query.addEventListener("change",update);
    return ()=>query.removeEventListener("change",update);
  },[]);
  const [replay,setReplay]=useState<JourneyReplay|null>(null);
  const seenJourneyStarts=useRef<Set<string>>(new Set());
  const journeyStart=journey?.startedAt??null;
  useEffect(()=>{
    if(!journeyStart||!journey)return;
    if(journey.status==="travelling"||journey.status==="paused"){
      seenJourneyStarts.current.add(journeyStart);
      setReplay(null);
    }else if(eligibleJourneyReplay(journey,Date.now())&&!seenJourneyStarts.current.has(journeyStart)){
      seenJourneyStarts.current.add(journeyStart);
      setReplay({journeyStart,playbackStartedAt:Date.now()});
    }
  },[journeyStart,journey?.status,journey?.stepMs,journey?.path?.length]);
  const replayIsCurrent=!!(replay&&replay.journeyStart===journeyStart);
  const replayDeadline=replayIsCurrent&&journey
    ? replay.playbackStartedAt+(journey.path.length-1)*journey.stepMs : 0;
  useEffect(()=>{
    const startsAt=journey?.startedAt?Date.parse(journey.startedAt):NaN;
    const travelling=journey?.status==="travelling"&&Number.isFinite(startsAt)
      &&journey.path.length>1&&journey.stepMs>0
      &&Date.now()<startsAt+(journey.path.length-1)*journey.stepMs;
    const replaying=replayDeadline>Date.now();
    const restStarted=lastRestedAt?Date.parse(lastRestedAt):NaN;
    const requestedEnd=restUntil?Date.parse(restUntil):NaN;
    const restEnd=Number.isFinite(requestedEnd)?requestedEnd:restStarted+REST_POSE_MS;
    const resting=!sleeping&&Number.isFinite(restStarted)
      &&Date.now()>=restStarted&&Date.now()<restEnd;
    // Synchronize the rendered frame even when the journey already expired
    // between polls. Otherwise an old clock can keep the sprite mid-walk.
    setClock(Date.now());
    if(!travelling&&!replaying&&!resting)return;
    const timer=window.setInterval(()=>{
      const now=Date.now();
      setClock(now);
      const travelActive=travelling&&now<startsAt+(journey!.path.length-1)*journey!.stepMs;
      if(!travelActive&&now>=replayDeadline&&(!resting||now>=restEnd))
        window.clearInterval(timer);
    },travelling||replaying?50:250);
    return ()=>window.clearInterval(timer);
  },[journeyStart,journey?.status,journey?.stepMs,journey?.path?.length,replayDeadline,lastRestedAt,restUntil,sleeping]);

  // D1 owns the route and arrival; presentation alone interpolates the shared timeline.
  const authoritative=position??START_POSITION;
  const frame=movementFrame({position:authoritative,journey,now:clock,sleeping,lastRestedAt,restUntil,budgetBenchRest,
    replay:replayIsCurrent?replay:null});
  const {walking:moving,seated}=frame;
  const restingOnGround=groundRest&&!moving&&!sleeping&&!seated;
  const current=frame.position;
  const route=journey?.path??[];
  const heading=nimoHeading(route,frame.progress,moving);
  const target=interactionLook?.target;
  const lookCenter=!target?undefined:interactionLook?.objectId===SHOP_ID?shopDisplayCenter(target.x,target.y)
    :interactionLook?.objectId===ORACLE_ID?oracleDisplayCenter(target.x,target.y)
    :interactionLook?.objectId===BENCH_ID?benchCenter(target.x,target.y):undefined;
  const lookHeading=interactionHeading(interactionLook,authoritative,!moving&&!seated,lookCenter);
  const oracleActive = withinOracleInteractionArea(current);
  // Follow the drawn character, including the interpolated journey and bench pose.
  const benchFocus=seated&&nook&&three.active&&three.status!=="fallback"?benchCenter(nook.x,nook.y):null;
  const focalPoint=project(benchFocus?{x:benchFocus.x,y:benchFocus.z}:seated&&nook?nook:current);
  const {viewportRef,viewX,viewY,viewWidth,viewHeight,scale,follow,resetCamera,toggleFollow,
    zoomIn,zoomOut,canZoomIn,canZoomOut,pinchHandlers}=useWorldCamera(
      focalPoint,seated,BASE_WIDTH,BASE_HEIGHT,three.active&&three.status!=="fallback",stopPress,
    );
  useLayoutEffect(()=>{
    if(!inventoryOpen)return;
    const place=()=>{
      const svg=canvasRef.current, viewport=viewportRef.current, popup=popupRef.current;
      const matrix=svg?.getScreenCTM();
      if(!svg||!viewport||!popup||!matrix)return;
      const point=svg.createSVGPoint();
      point.x=focalPoint.x;point.y=focalPoint.y-20;
      const anchor=point.matrixTransform(matrix);
      const rect=viewport.getBoundingClientRect();
      const x=anchor.x-rect.left,y=anchor.y-rect.top;
      const w=popup.offsetWidth,h=popup.offsetHeight;
      const left=x+24+w<=rect.width-8?x+24:x-24-w;
      const next={left:Math.max(8,Math.min(left,rect.width-w-8)),top:Math.max(8,Math.min(y-h/2,rect.height-h-8))};
      setPopupPosition(old=>old.left===next.left&&old.top===next.top?old:next);
    };
    place();
    const observer=new ResizeObserver(place);
    if(viewportRef.current)observer.observe(viewportRef.current);
    if(popupRef.current)observer.observe(popupRef.current);
    return()=>observer.disconnect();
  },[inventoryOpen,focalPoint.x,focalPoint.y,viewX,viewY,viewWidth,viewHeight]);
  const visitedKeys = new Set(visited.map(p => `${p.x}:${p.y}`));
  // Seeing a tile on the full grid does not mean it has been inspected.
  const flowerSprites=useMemo(()=>(flowers??[
    {id:"wildflowers_001",x:13,y:11,blooms:3},
    {id:"wildflowers_002",x:2,y:8,blooms:2},
    {id:"wildflowers_003",x:8,y:12,blooms:3},
    {id:"wildflowers_004",x:13,y:5,blooms:2},
    {id:"wildflowers_005",x:5,y:14,blooms:2},
  ]).map(f=>({...f,kind:"wildflowers" as const})),[flowers]);
  // Trust the Worker’s plot positions during staggered web/Worker deploys.
  const mapObjects=useMemo(()=>plots.length ? objects.filter(o=>o.kind!=="plot").concat(plots.map(({id,x,y})=>({id,x,y,kind:"plot" as const}))) : objects,[plots]);
  const miniX=Math.round(seated&&nook?nook.x:current.x),miniY=Math.round(seated&&nook?nook.y:current.y);
  const miniPosition=useMemo(()=>({x:miniX,y:miniY}),[miniX,miniY]);
  const sprites = [...mapObjects, ...flowerSprites,...groundItems.map(item=>({...item,itemKind:item.kind,pot:pots.find(p=>p.id===item.id),kind:"ground_item" as const})),
    ...(discoveryMarker?[{id:DISCOVERY_MARKER_ID,x:discoveryMarker.x,y:discoveryMarker.y,kind:"discovery_marker" as const}]:[]),
    ...(seated?[]:[{ x: current.x, y: current.y, kind: "nimo" as const, id: "nimo" }])]
    .sort((a, b) => (a.x + a.y) - (b.x + b.y) || a.x - b.x);

  const viewBox=`${viewX} ${viewY} ${viewWidth} ${viewHeight}`;
  const hoverId=useId().replace(/[^a-zA-Z0-9_-]/g,"");
  const tileHover=useMapTileHover(canvasRef,MAP_PROJECTION,SIZE,viewBox,selectedObjectId,
    three.status==="ready"?three.hoverObject:undefined);
  const terrainRevision=three.active ? [
    showGrid,oracleActive,moving?route.map(p=>`${p.x}:${p.y}`).join(","):"",
  ].join("|") : undefined;
  return (
    <div className="nimo-map" data-world-renderer={three.active?three.status:"svg"}>
      <div className="nimo-map-viewport" ref={viewportRef} style={lockedTerrainStyle(viewX,viewY,scale,three.status==="ready",DEFAULT_LOCKED_PALETTE)}>
      {three.active&&<div className="nimo-three-surface" ref={three.host} aria-hidden="true"/>}
      <svg ref={canvasRef} data-locked-palette={DEFAULT_LOCKED_PALETTE} {...pinchHandlers} {...tileHover.handlers} className="nimo-map-canvas" viewBox={viewBox} role="group"
        aria-label={`Isometric ${SIZE} by ${SIZE} map showing Nimo near column ${Math.round(current.x) + 1}, row ${Math.round(current.y) + 1}, with trees and rocks.`}>
        <defs>
          <linearGradient id="nimo-ground" x1="0" y1="0" x2="0.8" y2="1">
            <stop offset="0" stopColor="#9bc17d"/><stop offset="1" stopColor="#719b63"/>
          </linearGradient>
        </defs>
        <GroundLayer revision={terrainRevision}>
        {tiles.map(tile => {
          const p = project(tile);
          const tileKey = `${tile.x}:${tile.y}`;
          const hasVisited = visitedKeys.has(tileKey);
          const points = `0,-${HH} ${HW},0 0,${HH} -${HW},0`;
          const variation = noise(tile.x, tile.y);
          const detail = noise(tile.x, tile.y, 3);
          const grass = ["#a9c98a", "#adc98c", "#b6cd91", "#a5c587", "#b0ca8c"][Math.floor(variation * 5)];
          return (
            <g key={`tile-${tile.x}-${tile.y}`} transform={`translate(${p.x} ${p.y})`}>
              <polygon points={points}
                fill={grass}
                data-three-tile={three.active?true:undefined}
                stroke={showGrid ? "#e2d19c" : "none"} strokeWidth={showGrid ? 1 : 0} />
              <path data-three-flat-grass="" d={detail > .5 ? "M-17 0 l4 -3 m17 11 l3 -4 m7 -10 l4 -3" : "M-11 -5 l3 -4 m14 9 l3 -4 m-6 12 l2 -3"}
                stroke="#648f5d" strokeWidth="1.15" strokeLinecap="round" fill="none" opacity=".52"/>
              {variation > .66 && <g data-three-flat-grass="" opacity=".42">
                <circle cx={-9 + detail * 12} cy={-2} r="1.5" fill="#d9d6a0"/>
                <circle cx={8 - detail * 7} cy={5} r="1" fill="#e9d8b2"/>
              </g>}
              {detail > .78 && <path data-three-flat-grass="" d="M-3 -3 l-3 -4 m3 4 l3 -5 M12 3 l-2 -4 m2 4 l3 -4" fill="none" stroke="#508957" strokeWidth="1.1" opacity=".5"/>}
              {oracleActive && withinOracleInteractionArea(tile) && (
                <polygon points={points} className="nimo-oracle-ground-glow"
                  fill="#8de4d2" stroke="#a0f7e7" strokeWidth="1.3" aria-hidden="true"/>
              )}
              <title>{`Column ${tile.x + 1}, row ${tile.y + 1}${hasVisited ? " · visited" : ""}`}</title>
            </g>
          );
        })}
        {moving && (
          <polyline points={route.map(p => {
            const projected = project(p);
            return `${projected.x},${projected.y}`;
          }).join(" ")} fill="none" stroke="#315c67" strokeWidth="2"
            strokeDasharray="5 5" strokeLinecap="round" opacity=".5"/>
        )}
        </GroundLayer>
        {sprites.map(sprite => {
          const p = project(sprite);
          const plot=sprite.kind==="plot"?plots.find(plot=>plot.id===sprite.id):undefined;
          const plantKind=sprite.kind==="plot"||sprite.kind==="shrub"?sprite.kind:undefined;
          const shopPlacement=three.active&&sprite.id===SHOP_ID?shopDisplayCenter(sprite.x,sprite.y):null;
          const shopCentre=shopPlacement?project({x:shopPlacement.x,y:shopPlacement.z}):null;
          const shopApron=shopPlacement?shopDisplayCorners().map(({x,z})=>{
            const point=project({x:shopPlacement.x+x,y:shopPlacement.z+z});
            return `${point.x-p.x},${point.y-p.y-2}`;
          }).join(" "):null;
          const benchHit=three.active&&sprite.id===BENCH_ID?[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,z])=>{
            const corner=benchDisplayPoint(sprite.x,sprite.y,x*BENCH_WIDTH/2,z*BENCH_DEPTH/2);
            const point=project({x:corner.x,y:corner.z});
            return `${point.x-p.x},${point.y-p.y-8}`;
          }).join(" "):null;
          const fruit=three.active&&sprite.kind==="tree"?gardenTreeFruit(sprite.id,fruitTrees.find(t=>t.id===sprite.id)?.seen_fruit):undefined;
          const oracleCenter=three.active&&sprite.id===ORACLE_ID?oracleDisplayCenter(sprite.x,sprite.y):null;
          const oracleHit=oracleCenter?project({x:oracleCenter.x,y:oracleCenter.z}):null;
          const inventoryTrigger=sprite.kind==="nimo"||(seated&&sprite.kind==="garden_nook");
          const selectable=sprite.kind!=="wildflowers"&&sprite.kind!=="ground_item"&&sprite.kind!=="nimo";
          const objectTrigger=selectable&&!inventoryTrigger;
          const objectName=sprite.kind==="ground_item"?itemDefinition(sprite.itemKind).label:gardenObjectName(sprite);
          const activate=()=>{if(inventoryTrigger)setInventoryOpen(open=>!open);else onSelectObject?.(sprite.id);};
          return <g key={sprite.id} transform={`translate(${p.x} ${p.y + 2})`}
            data-three-planting={three.active?plantKind:undefined}
            data-three-plot-stage={three.active&&sprite.kind==="plot"?plot?.stage??"empty":undefined}
            data-three-plot-crop={three.active?plot?.crop:undefined}
            data-three-oracle-awake={oracleCenter?oracleActive:undefined}
            data-three-fruit={fruit}
            data-three-entity={three.active?sprite.id:undefined}
            data-three-grass-exclusion={three.active&&(sprite.kind==="wildflowers"||sprite.kind==="plot"||sprite.kind==="discovery_marker"||sprite.kind==="gallery_wall"||sprite.kind==="terminal")?true:undefined}
            data-three-x={three.active?sprite.x:undefined}
            data-three-z={three.active?sprite.y:undefined}
            data-three-nimo-helmet={three.active&&sprite.kind==="nimo"&&wearsMiningHelmet?true:undefined}
            data-three-nimo={three.active&&sprite.kind==="nimo"?(sleeping?"sleep":moving?"walk":restingOnGround?"ground-rest":thinking?"think":"idle"):undefined}
            data-three-stride={three.active&&sprite.kind==="nimo"&&moving?frame.legSwing:undefined}
            data-three-lift={three.active&&sprite.kind==="nimo"&&moving?frame.bodyBob:undefined}
            data-three-heading={three.active&&sprite.kind==="nimo"?heading:undefined}
            data-three-look-heading={three.active&&sprite.kind==="nimo"?lookHeading:undefined}
            data-three-nimo-glow={three.active&&sprite.kind==="nimo"&&oracleActive?true:undefined}
            data-nimo-inventory-trigger={inventoryTrigger?true:undefined}
            data-garden-object={objectTrigger?sprite.id:undefined}
            data-map-hover-object={selectable?sprite.id:undefined}
            role={inventoryTrigger||selectable?"button":undefined}
            tabIndex={inventoryTrigger||selectable?0:undefined}
            aria-expanded={inventoryTrigger?inventoryOpen:undefined}
            aria-label={inventoryTrigger?"Nimo’s inventory":`${selectable?"View details for":"Map feature:"} ${objectName} at (${Math.round(sprite.x)+1},${Math.round(sprite.y)+1})`}
            onClick={inventoryTrigger||selectable?()=>{if(objectTrigger&&press.current?.opened){press.current=null;return;}activate();}:undefined}
            onContextMenu={objectTrigger?e=>{e.preventDefault();stopPress();onSelectObject?.(sprite.id,true);}:undefined}
            onPointerDown={objectTrigger?e=>{
              stopPress();press.current=null;
              if(e.pointerType!=="touch"&&e.pointerType!=="pen")return;
              const hold={x:e.clientX,y:e.clientY,opened:false,timer:0};
              hold.timer=window.setTimeout(()=>{hold.opened=true;onSelectObject?.(sprite.id,true);},480);
              press.current=hold;
            }:undefined}
            onPointerMove={objectTrigger?e=>{
              if(press.current&&Math.hypot(e.clientX-press.current.x,e.clientY-press.current.y)>10)stopPress();
            }:undefined}
            onPointerUp={objectTrigger?stopPress:undefined} onPointerCancel={objectTrigger?stopPress:undefined}
            onPointerLeave={objectTrigger?stopPress:undefined}
            onKeyDown={inventoryTrigger||selectable?event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();activate();}else if(objectTrigger&&(event.key==="ContextMenu"||(event.shiftKey&&event.key==="F10"))){event.preventDefault();onSelectObject?.(sprite.id,true);}}:undefined}
            style={inventoryTrigger||selectable?{cursor:"pointer"}:undefined}>
            {sprite.kind==="ground_item"?<g aria-label={objectName}>
              <ellipse rx="8" ry="4" cy="2" fill="#24352d" opacity=".3"/>
              {sprite.pot?<g><path d="M-8 -10 H8 L5 1 H-5 Z" fill="#b86d4b" stroke="#744b35" strokeWidth="1.3"/><ellipse cy="-10" rx="8.5" ry="3.8" fill={sprite.pot.soil?"#64432c":"#8d4f37"} stroke="#744b35"/>{sprite.pot.stage==="dry"?<ellipse cy="-10" rx="2" ry="1.6" fill="#e3c7a1"/>:null}{sprite.pot.species&&(sprite.pot.stage==="growing"||sprite.pot.stage==="sapling")?<g transform={sprite.pot.stage==="sapling"?"translate(0 -5) scale(1.5)":"translate(0 -4)"}><path d="M0 -6 V-16" stroke="#526b32" strokeWidth="2"/><ellipse cx="-3" cy="-14" rx="5" ry="3" transform="rotate(20 -3 -14)" fill={TREE_SPECIES[sprite.pot.species].color}/><ellipse cx="3" cy="-17" rx="5" ry="3" transform="rotate(-25 3 -17)" fill="#83b476"/></g>:null}</g>:<>
              <ellipse rx="5" ry="3" cy="-2" fill={itemDefinition(sprite.itemKind).category==="seed"?"#d6ad72":sprite.itemKind==="amber"?"#e5ad45":sprite.itemKind==="blue"?"#6a9fd6":sprite.itemKind==="red"?"#d66561":"#c8ddd3"} stroke="#64533a" strokeWidth="1.2"/>
              <path d="M-2 -3 Q0 -5 3 -3" stroke="#fff7ce" fill="none" strokeWidth="1" opacity=".8"/></>}
              <title>{objectName+(sprite.pot?" · "+sprite.pot.stage+(sprite.pot.species?" "+sprite.pot.species:""):"")+" · "+sprite.id+" at ("+(sprite.x+1)+", "+(sprite.y+1)+")"}</title>
            </g>:sprite.kind === "nimo" ? restingOnGround?<SeatedCharacter ground helmet={wearsMiningHelmet}/>:<Character helmet={wearsMiningHelmet} sleeping={sleeping} thinking={thinking} oracleActive={oracleActive} walking={moving} legSwing={reducedMotion?0:frame.legSwing} bodyBob={reducedMotion?0:frame.bodyBob}/> : sprite.kind==="wildflowers" ? <><Wildflowers blooms={sprite.blooms}/><title>Wildflowers at ({sprite.x+1},{sprite.y+1}) · {sprite.blooms} blooms</title></> : <>
              <g data-map-hover-art="" id={`garden-art-${hoverId}-${sprite.id}`}>{sprite.kind==="discovery_marker"?<g aria-hidden="true">
                <ellipse cy="2" rx="15" ry="6" fill="#24352d" opacity=".55"/>
                <path d="M-14 1 L-10 -5 L10 -5 L15 1 L8 6 L-9 6Z" fill="#727970" stroke="#434a42"/>
                <path d="M-9 -5 L-5 -11 L7 -11 L10 -6 L5 -3 L-5 -3Z" fill="#999b87" stroke="#585d50"/>
                <path d="M-5 -11 L-1 -16 L4 -17 L7 -12 L4 -9 L-3 -9Z" fill="#c7b685" stroke="#686954"/>
              </g>:sprite.kind==="garden_nook" ? <GardenNook withNimo={seated} helmet={wearsMiningHelmet} sleeping={sleeping} thinking={thinking}/> : sprite.kind==="gallery_wall" ? <GalleryWallSprite art={galleryWall}/> : <Scenery kind={sprite.kind} oracleActive={oracleActive} stage={plots.find(p=>p.id===sprite.id)?.stage} crop={plots.find(p=>p.id===sprite.id)?.crop}/>}</g>
              <circle cx="0" cy="-14" r="29" fill="transparent"/>
              {fruit&&<ellipse data-three-model-hit aria-hidden="true" cx="0" cy="-47" rx="29" ry="29" fill="transparent"/>}
              {oracleHit&&<path data-three-model-hit aria-hidden="true" fill="transparent"
                transform={`translate(${oracleHit.x-p.x} ${oracleHit.y-p.y-2})`}
                d="M-55 3 L-40 -52 L-30 -102 L0 -119 L32 -103 L41 -56 L55 3 L0 26Z"/>}
              {benchHit&&<polygon data-three-model-hit aria-hidden="true" points={benchHit} stroke="transparent" strokeWidth="18" fill="transparent"/>}
              {shopApron&&<polygon data-three-shop-hit aria-hidden="true" fill="transparent" points={shopApron}/>}
              {shopCentre&&<path data-three-shop-hit aria-hidden="true" fill="transparent"
                transform={`translate(${shopCentre.x-p.x} ${shopCentre.y-p.y-2}) scale(1.5)`}
                d="M-52 -6 L-42 -57 L-20 -84 L1 -98 L36 -79 L54 -37 L53 -2 L14 24 L-20 20Z"/>}
              <title>{`View details for ${objectName}`}</title>
            </>}
          </g>;
        })}
      </svg>
      <svg className="nimo-map-tile-hover" viewBox={viewBox} aria-hidden="true">
        <polygon ref={tileHover.outline} points={`0,-${HH-1} ${HW-2},0 0,${HH-1} -${HW-2},0`}
          fill="#45a4f6" fillOpacity=".18" stroke={MAP_HOVER_BLUE} strokeWidth="2"
          strokeLinejoin="round" vectorEffect="non-scaling-stroke" visibility="hidden"/>
        <defs>
          <filter id={`garden-hover-${hoverId}`} x="-35%" y="-35%" width="170%" height="170%" colorInterpolationFilters="sRGB">
            <feMorphology ref={tileHover.spread} in="SourceAlpha" operator="dilate" radius="2" result="expanded"/>
            <feComposite in="expanded" in2="SourceAlpha" operator="out" result="edge"/>
            <feFlood floodColor={MAP_HOVER_BLUE}/>
            <feComposite in2="edge" operator="in"/>
          </filter>
        </defs>
        <use ref={tileHover.objectOutline} filter={`url(#garden-hover-${hoverId})`} visibility="hidden"/>
      </svg>
        {objectCard}
        {inventoryOpen&&inventory&&<div ref={popupRef} className="nimo-inventory-popup" style={popupPosition} role="region" aria-label="Nimo’s bag">
          <button className="nimo-inventory-close" type="button" aria-label="Close inventory" onClick={()=>setInventoryOpen(false)}>×</button>
          {inventory}
        </div>}
       <div className="nimo-map-status-stack">
        {three.active&&three.status!=="ready"&&<div className="nimo-renderer-choice">
          <span role="status" className="nimo-renderer-status">
            {three.status==="fallback"?"3D unavailable. Showing original map.":"Loading 3D view…"}
          </span>
        </div>}
        {renderActivity?.(moving&&!sleeping)}
        <div className="nimo-map-controls nimo-map-actions" role="group" aria-label="Map view">
          <button type="button" aria-pressed={follow} onClick={toggleFollow}>{follow ? "Unfollow Nimo" : "Follow Nimo"}</button>
          <button type="button" aria-pressed={showGrid} onClick={() => setShowGrid(value => !value)}>{showGrid ? "Hide grid" : "Show grid"}</button>
          <button type="button" onClick={resetCamera}>Reset view</button>
        </div>
       </div>
       <div className="nimo-map-controls nimo-map-zoom" role="group" aria-label="Map zoom">
         <button type="button" onClick={zoomIn} disabled={!canZoomIn} aria-label="Zoom in">+</button>
         <button type="button" onClick={zoomOut} disabled={!canZoomOut} aria-label="Zoom out">−</button>
       </div>
       <GardenMinimap objects={mapObjects} plots={plots} fruitTrees={fruitTrees} flowers={flowerSprites}
         marker={discoveryMarker} nimo={miniPosition} shopModel={three.active&&three.status==="ready"}/>
       </div>
       {showMapDiagnostics&&<div className="nimo-map-footer">
        <span><strong>Nimo</strong> · {moving ?
          `${journey?.status === "paused" ? "Paused" : "Walking"} toward tile (${route[route.length-1].x+1}, ${route[route.length-1].y+1})` :
          `tile (${authoritative.x+1}, ${authoritative.y+1})`}</span>
        <span className="nimo-map-preview">{visited.length} visited · {seenTiles.length} recorded sightings · {inspected.length} inspected</span>
      </div>}
      {showMapDiagnostics && inspected.length > 0 && (
        <details className="nimo-map-discoveries">
          <summary>Inspected objects ({inspected.length})</summary>
          <ul>
            {inspected.map(item => (
              <li key={`${item.x}:${item.y}`}>{item.kind} at ({item.x + 1}, {item.y + 1})</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
