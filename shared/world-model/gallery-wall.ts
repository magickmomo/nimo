import type {Point} from "./map-layout";
import type {SketchStroke as Stroke} from "./sketch-stroke";
import {LIVE_GARDEN_LANDMARKS} from "./live-garden-layout";

export const GALLERY_WALL=LIVE_GARDEN_LANDMARKS.GA;
export const GALLERY_WALL_ID=GALLERY_WALL.id;

export function isByGalleryWall(position:Point){
  return Math.abs(position.x-GALLERY_WALL.x)+Math.abs(position.y-GALLERY_WALL.y)===1;
}

export type GalleryArtwork={id:number;title:string;paper_color?:string;ink:string};

const MAX_STROKES=160;
const MAX_POINTS=24;
const MAX_BYTES=MAX_STROKES*(6+MAX_POINTS*2);
const HEX=/^#[0-9a-f]{6}$/i;
export const MAX_GALLERY_INK_LENGTH=Math.ceil(MAX_BYTES/3)*4;

// All coordinates fit in one byte. Keep the full vector drawing (not a
// clipped sample), without repeating JSON keys across up to 160 strokes.
export function packGalleryInk(strokes:unknown){
  if(!Array.isArray(strokes)||strokes.length>MAX_STROKES)return "";
  const bytes:number[]=[];
  for(const stroke of strokes as Stroke[]){
    if(!stroke||!Array.isArray(stroke.points)||stroke.points.length<2||stroke.points.length>MAX_POINTS)continue;
    if(!stroke.points.every(p=>Array.isArray(p)&&p.length===2&&Number.isInteger(p[0])&&p[0]>=0&&p[0]<=240&&
      Number.isInteger(p[1])&&p[1]>=0&&p[1]<=180))continue;
    const rgb=typeof stroke.color==="string"&&HEX.test(stroke.color)?Number.parseInt(stroke.color.slice(1),16):0x333333;
    // Three previously unused high bits encode mark kind, retaining the exact
    // legacy byte layout and maximum size for ordinary lines.
    const kind=stroke.media==="eraser"?3:stroke.shape==="polygon"?1:stroke.shape==="ellipse"?2:0;
    const width=Number.isInteger(stroke.width)?Math.max(1,Math.min(kind===3?32:16,stroke.width)):1;
    const opacity=typeof stroke.opacity==="number"&&Number.isFinite(stroke.opacity)
      ?Math.max(0,Math.min(100,Math.round(stroke.opacity*100))):255;
    bytes.push(stroke.points.length|(kind<<5),rgb>>16,(rgb>>8)&255,rgb&255,width,opacity);
    for(const [x,y] of stroke.points)bytes.push(x,y);
  }
  return btoa(String.fromCharCode(...bytes));
}

export function unpackGalleryInk(ink:string):Stroke[]{
  if(ink.length>MAX_GALLERY_INK_LENGTH)return [];
  let bytes:string;
  try{bytes=atob(ink);}catch{return [];}
  const strokes:Stroke[]=[];
  for(let i=0;i<bytes.length&&strokes.length<MAX_STROKES;){
    const header=bytes.charCodeAt(i++),count=header&31,kind=header>>5;
    if(kind>3||count<2||count>MAX_POINTS||(kind===1&&count<3)||(kind===2&&count!==2)||i+5+2*count>bytes.length)return [];
    const rgb=(bytes.charCodeAt(i++)<<16)|(bytes.charCodeAt(i++)<<8)|bytes.charCodeAt(i++);
    const width=bytes.charCodeAt(i++);
    const opacity=bytes.charCodeAt(i++);
    const points:[number,number][]=[];
    for(let j=0;j<count;j++){
      const x=bytes.charCodeAt(i++),y=bytes.charCodeAt(i++);
      if(x>240||y>180)return [];
      points.push([x,y]);
    }
    strokes.push({points,color:"#"+rgb.toString(16).padStart(6,"0"),width,
      ...(opacity<=100?{opacity:opacity/100}:{}),...(kind===1?{shape:"polygon" as const}:kind===2?{shape:"ellipse" as const}:kind===3?{media:"eraser" as const}:{})});
  }
  return strokes;
}
