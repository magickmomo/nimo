"use client";

import {useState} from "react";

import {SketchCanvas,sketchInk,sketchOpacity,sketchPaper,sketchWidth,type CanvasStroke} from "../../../artworks/sketch-canvas";
import {ellipseBounds} from "../../../../../shared/world-model/sketch-stroke";
type Artwork={id:number;title:string;strokes:CanvasStroke[];paper_color?:string};
export type SocialDraft={day:string;createdAt:string;text:string;artwork:Artwork|null};

export function SocialDraftCard({draft}:{draft:SocialDraft}){
  const [notice,setNotice]=useState("");
  const {artwork}=draft;
  async function copy(text:string,label:string){
    try{await navigator.clipboard.writeText(text);setNotice(label+" copied.");}
    catch{setNotice("Could not copy automatically. You can select the text.");}
  }
  function download(){
    if(!artwork)return;
    const canvas=document.createElement("canvas");
    canvas.width=960;canvas.height=720;
    const ctx=canvas.getContext("2d");
    if(!ctx){setNotice("Could not prepare the artwork.");return;}
    ctx.scale(4,4);ctx.fillStyle=sketchPaper(artwork.paper_color);ctx.fillRect(0,0,240,180);
    ctx.lineCap="round";ctx.lineJoin="round";
    for(const {points,color,width,opacity,media,shape} of artwork.strokes){
      if(!points.length)continue;
      ctx.beginPath();ctx.strokeStyle=ctx.fillStyle=media==="eraser"?sketchPaper(artwork.paper_color):sketchInk(color);ctx.lineWidth=sketchWidth(width,opacity,media);ctx.globalAlpha=sketchOpacity(opacity);
      if(shape==="ellipse"&&points.length===2){
        const {cx,cy,rx,ry}=ellipseBounds(points);ctx.ellipse(cx,cy,rx,ry,0,0,Math.PI*2);ctx.fill();continue;
      }
      ctx.moveTo(...points[0]);
      for(const point of points.slice(1))ctx.lineTo(...point);
      if(shape==="polygon"){ctx.closePath();ctx.fill("evenodd");}else ctx.stroke();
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
    {artwork&&<div style={{maxWidth:240}}><SketchCanvas drawing={artwork}/></div>}
    <div className="voice-controls">
      <button type="button" onClick={()=>void copy(draft.text,"Draft")}>Copy draft</button>
      {artwork&&<button type="button" onClick={download}>Download PNG</button>}
    </div>
    {notice&&<p role="status">{notice}</p>}
  </article>;
}
