"use client";
import {useEffect,useState} from "react";
import {CHARACTER_COLORS,CHARACTER_SLIDERS,DEFAULT_APPEARANCE,currentAppearance,parseAppearance,type CharacterAppearance,type CharacterHistory,type ColorKey,type NumericKey} from "../../../../../shared/world-model/character-appearance";
import {characterHistory,mutateCharacter,type CharacterMutation} from "../../../../lib/character-appearance-client";
import StudioViewport,{exportCharacter,type Pose,type View} from "./studio-viewport";
const groups:{name:string;fields:[NumericKey,string][]}[]=[
  {name:"Body",fields:[["width","Width"],["height","Height"],["depth","Depth"],["crownTaper","Crown taper"],["rearCurvature","Rear curvature"]]},
  {name:"Visor and eyes",fields:[["visorWidth","Visor width"],["visorHeight","Visor height"],["visorDepth","Visor depth"],["eyeSize","Eye size"],["eyeSpacing","Eye spacing"],["eyeHeight","Eye height"]]},
  {name:"Legs",fields:[["legLength","Length"],["legThickness","Thickness"],["legSpacing","Spacing"]]},
  {name:"Surface",fields:[["roughness","Roughness"]]}
];
const colorLabels:Record<ColorKey,string>={shell:"Shell",rim:"Visor rim",visor:"Visor",eyes:"Eyes",legs:"Front legs",hindLegs:"Rear legs"};
const poseOptions:[Pose,string][]=[["idle","Standing"],["walk","Walking"],["bench-rest","Sitting"],["sleep","Sleeping"],["bench-sleep","Bench sleep"]];
const viewOptions:[View,string][]=[["garden","Garden"],["front","Front"],["side","Side"],["rear","Rear"],["top","Top"]];
type Edits={past:CharacterAppearance[];present:CharacterAppearance;future:CharacterAppearance[]};
const fresh=(present:CharacterAppearance):Edits=>({past:[],present,future:[]});
const same=(a:CharacterAppearance,b:CharacterAppearance)=>JSON.stringify(a)===JSON.stringify(b);
export default function CharacterStudio({preview}:{preview:boolean}){
  const [edits,setEdits]=useState<Edits>(()=>fresh({...DEFAULT_APPEARANCE}));
  const [history,setHistory]=useState<CharacterHistory>({activeId:null,versions:[]});
  const [activeLoaded,setActiveLoaded]=useState(false);
  const [name,setName]=useState(""),[pose,setPose]=useState<Pose>("idle"),[view,setView]=useState<View>("garden"),[viewRevision,setViewRevision]=useState(0);
  const [helmet,setHelmet]=useState(false),[compare,setCompare]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
  const [tab,setTab]=useState("Body");
  const active=currentAppearance(history);
  const value=edits.present;
  useEffect(()=>{
    let alive=true;
    void characterHistory(preview).then(h=>{if(alive){setHistory(h);setEdits(fresh(currentAppearance(h)));setActiveLoaded(true);}}).catch(e=>{if(alive)setError(String(e.message??e));});
    return()=>{alive=false;};
  },[preview]);
  function edit(next:CharacterAppearance){setEdits(s=>same(s.present,next)?s:{past:[...s.past.slice(-149),s.present],present:next,future:[]});setCompare(false);}
  function change<K extends keyof CharacterAppearance>(key:K,v:CharacterAppearance[K]){setEdits(s=>{const next={...s.present,[key]:v};return same(s.present,next)?s:{past:[...s.past.slice(-149),s.present],present:next,future:[]};});setCompare(false);}
  function undo(){setEdits(s=>s.past.length?{past:s.past.slice(0,-1),present:s.past[s.past.length-1],future:[s.present,...s.future]}:s);}
  function redo(){setEdits(s=>s.future.length?{past:[...s.past,s.present],present:s.future[0],future:s.future.slice(1)}:s);}
  async function mutate(mutation:CharacterMutation){
    if(busy||!activeLoaded)return;setBusy(true);setError("");setNotice("");
    try{
      const result=await mutateCharacter(preview,mutation);setHistory(result);
      if(mutation.action==="apply"){setEdits(fresh(currentAppearance(result)));setCompare(false);}
      setNotice(mutation.action==="save"&&!mutation.apply?"Version saved.":preview?"Applied to this preview garden only.":"Applied to the garden. Open the garden to inspect it.");
      if(mutation.action==="save")setName("");
    }catch(e){setError(e instanceof Error?e.message:"Could not save model");}finally{setBusy(false);}
  }
  function downloadParameters(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="nimo-appearance.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  async function importParameters(file:File){
    try{if(file.size>4096)throw Error("Appearance file is too large");const next=parseAppearance(JSON.parse(await file.text()));if(!next)throw Error("Invalid Pebble appearance file");edit(next);setError("");}catch(e){setError(e instanceof Error?e.message:"Invalid appearance");}
  }
  return <div className="character-studio">
    <header className="studio-header"><div><a href="/world/settings">← Settings</a><h1>Character Studio</h1></div><a className="studio-link" href="/">Open garden</a></header>
    {preview&&<p className="studio-preview-banner">Preview only — versions and applied changes are saved in this browser, not the live garden.</p>}
    <div className="studio-grid">
      <section className="studio-stage">
        <StudioViewport appearance={compare?active:value} pose={pose} view={view} viewRevision={viewRevision} helmet={helmet} compare={compare}/>
        <div className="studio-stage-controls">
          <div className="studio-options" aria-label="Camera views">{viewOptions.map(([id,label])=><button key={id} type="button" aria-pressed={view===id} onClick={()=>{setView(id);setViewRevision(n=>n+1);}}>{label}</button>)}</div>
          <div className="studio-options" aria-label="Animation preview">{poseOptions.map(([id,label])=><button type="button" key={id} aria-pressed={pose===id} onClick={()=>setPose(id)}>{label}</button>)}</div>
          <label className="studio-check"><input type="checkbox" checked={helmet} onChange={e=>setHelmet(e.target.checked)}/> Mining helmet</label>
          <label className="studio-check"><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/> Compare applied version</label>
        </div>
      </section>
      <section className="studio-controls">
        <div className="studio-toolbar"><button type="button" disabled={!edits.past.length} onClick={undo}>Undo</button><button type="button" disabled={!edits.future.length} onClick={redo}>Redo</button><button type="button" onClick={()=>edit({...DEFAULT_APPEARANCE})}>Reset</button></div>
        <div className="studio-tabs" role="tablist" aria-label="Appearance controls">{groups.map(g=><button type="button" role="tab" aria-selected={tab===g.name} key={g.name} onClick={()=>setTab(g.name)}>{g.name}</button>)}<button role="tab" type="button" aria-selected={tab==="Colour"} onClick={()=>setTab("Colour")}>Colour</button></div>
        <div className="studio-fields" role="tabpanel" aria-label={tab}>
          {groups.find(g=>g.name===tab)?.fields.map(([key,label])=>{
            const [min,max]=CHARACTER_SLIDERS[key],isOffset=key==="crownTaper"||key==="rearCurvature"||key==="eyeHeight",unit=isOffset?Math.round(value[key]*1000)/10:Math.round(value[key]*100);
            return <label className="studio-range" key={key}><span>{label}<output>{unit}%</output></span><input aria-label={label} type="range" min={min} max={max} step={isOffset?.005:.01} value={value[key]} onChange={e=>change(key,Number(e.target.value))}/></label>;
          })}
          {tab==="Colour"&&Object.keys(CHARACTER_COLORS).map(k=>{const key=k as ColorKey;return <label className="studio-color" key={key}>{colorLabels[key]}<input aria-label={colorLabels[key]} type="color" value={value[key]} onChange={e=>change(key,e.target.value)}/><span>{value[key]}</span></label>;})}
        </div>
        <div className="studio-save">
          <label>Version name<input type="text" maxLength={60} placeholder="e.g. Softer crown" value={name} onChange={e=>setName(e.target.value)}/></label>
          <div className="studio-toolbar"><button type="button" disabled={!name.trim()||busy||!activeLoaded} onClick={()=>void mutate({action:"save",name,appearance:value,apply:false})}>Save version</button><button type="button" className="studio-primary" disabled={!name.trim()||busy||!activeLoaded} onClick={()=>void mutate({action:"save",name,appearance:value,apply:true})}>Save &amp; Apply</button></div>
          <div className="studio-toolbar"><button type="button" onClick={()=>void exportCharacter(value).catch(e=>setError(e.message))}>Export GLB</button><button type="button" onClick={downloadParameters}>Export settings</button><label className="studio-import">Import settings<input type="file" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];if(f)void importParameters(f);e.target.value="";}}/></label></div>
          {error&&<p role="alert" className="studio-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
        </div>
      </section>
    </div>
    <section className="studio-history"><h2>Saved versions</h2><div className="studio-version"><div><strong>Original Pebble</strong><small>{history.activeId===null?"Applied":"Base model from PR #348"}</small></div><button type="button" onClick={()=>edit({...DEFAULT_APPEARANCE})}>Load</button><button type="button" disabled={history.activeId===null||busy||!activeLoaded} onClick={()=>void mutate({action:"apply",id:null})}>Restore</button></div>
      {history.versions.map(v=><div key={v.id} className="studio-version"><div><strong>{v.name}</strong><small>{v.id===history.activeId?"Applied · ":""}{new Date(v.createdAt).toLocaleString()}</small></div><button type="button" onClick={()=>edit(v.appearance)}>Load</button><button type="button" disabled={v.id===history.activeId||busy} onClick={()=>void mutate({action:"apply",id:v.id})}>Apply</button></div>)}
    </section>
  </div>;
}
