"use client";

import {useState} from "react";

type Stroke={points:[number,number][];color:string;width:number};
type Artwork={id:number;title:string;strokes:Stroke[]};
export type SocialDraft={day:string;createdAt:string;text:string;artwork:Artwork|null};
const canonicalWorld="https://nimo-thirteenaladdins-projects.vercel.app/world";

export function SocialDraftCard({draft}:{draft:SocialDraft}){
  const [notice,setNotice]=useState("");
  const {artwork}=draft;
  const url=new URL(canonicalWorld);
  url.search=new URLSearchParams({utm_source:"bluesky",utm_medium:"social",utm_campaign:"nimo_field_notes",utm_content:draft.day}).toString();
  async function copy(text:string,label:string){
    try{await navigator.clipboard.writeText(text);setNotice(label+" copied.");}
    catch{setNotice("Could not copy automatically. You can select the text or link.");}
  }
  function download(){
    if(!artwork)return;
    const canvas=document.createElement("canvas");
    canvas.width=960;canvas.height=720;
    const ctx=canvas.getContext("2d");
    if(!ctx){setNotice("Could not prepare the artwork.");return;}
    ctx.scale(4,4);ctx.fillStyle="#f8f4e8";ctx.fillRect(0,0,240,180);
    ctx.lineCap="round";ctx.lineJoin="round";
    for(const {points,color,width} of artwork.strokes){
      if(!points.length)continue;
      ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=width;
      ctx.moveTo(...points[0]);
      for(const point of points.slice(1))ctx.lineTo(...point);
      ctx.stroke();
    }
    canvas.toBlob(blob=>{
      if(!blob){setNotice("Could not prepare the PNG.");return;}
      const img=URL.createObjectURL(blob);
      const link=document.createElement("a");
      link.href=img;link.download="nimo-sketch-"+artwork.id+".png";link.click();
      setTimeout(()=>URL.revokeObjectURL(img),1000);
    },"image/png");
  }
  return <article className="world-card">
    <h2>{artwork?"Sketch: "+artwork.title:"Thought"}</h2>
    <p className="meta"><time dateTime={draft.createdAt}>{draft.day} UTC</time></p>
    <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{draft.text}</p>
    {artwork&&<svg role="img" aria-label={artwork.title} width="240" height="180" viewBox="0 0 240 180" style={{display:"block",maxWidth:"100%",background:"#f8f4e8"}}>
      {artwork.strokes.map((stroke,i)=><polyline key={i} points={stroke.points.map(p=>p.join(",")).join(" ")} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round"/>)}
    </svg>}
    <div className="voice-controls">
      <button type="button" onClick={()=>void copy(draft.text,"Draft")}>Copy draft</button>
      <button type="button" onClick={()=>void copy(url.href,"World link")}>Copy tracked world link</button>
      {artwork&&<button type="button" onClick={download}>Download PNG</button>}
    </div>
    <p className="meta"><a href={url.href}>Tracked world link</a></p>
    {notice&&<p role="status">{notice}</p>}
  </article>;
}
