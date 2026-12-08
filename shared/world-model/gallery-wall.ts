import type {Point,WorldObject} from "./map-layout";

export const GALLERY_WALL_ID="gallery_wall_001";
// Up-screen from the garden nook in the isometric view, with open grass between them.
export const GALLERY_WALL={id:GALLERY_WALL_ID,x:3,y:10,kind:"gallery_wall"} as const satisfies WorldObject;

export function isByGalleryWall(position:Point){
  return Math.abs(position.x-GALLERY_WALL.x)+Math.abs(position.y-GALLERY_WALL.y)===1;
}

type Stroke={points:[number,number][];color:string;width:number;opacity?:number};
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
    const width=Number.isInteger(stroke.width)?Math.max(1,Math.min(16,stroke.width)):1;
    const opacity=typeof stroke.opacity==="number"&&Number.isFinite(stroke.opacity)
      ?Math.max(0,Math.min(100,Math.round(stroke.opacity*100))):255;
    bytes.push(stroke.points.length,rgb>>16,(rgb>>8)&255,rgb&255,width,opacity);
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
    const count=bytes.charCodeAt(i++);
    if(count<2||count>MAX_POINTS||i+5+2*count>bytes.length)return [];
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
      ...(opacity<=100?{opacity:opacity/100}:{})});
  }
  return strokes;
}
