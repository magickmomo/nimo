import {memo,useMemo} from "react";
import {sketchInk,sketchOpacity,sketchPaper,sketchWidth} from "../artworks/sketch-canvas";
import {unpackGalleryInk,type GalleryArtwork} from "../../../shared/world-model/gallery-wall";

// Project a 45° anticlockwise ground-plane turn into the map view.
// Compress the face in X and lift its right end, without tilting the posts.
const axis=Math.SQRT1_2;
const boardTransform=`matrix(${axis} ${-axis*16/29} 0 1 0 0)`;

export const GalleryWallSprite=memo(function GalleryWallSprite({art}:{art?:GalleryArtwork|null}){
  const packed=art?.ink;
  const strokes=useMemo(()=>packed?unpackGalleryInk(packed):[],[packed]);
  return <g aria-hidden="true">
    <ellipse cy="3" rx="23" ry="8" fill="#25392c" opacity=".26"/>
    <g data-gallery-board="angled" transform={boardTransform}>
      <path d="M-18 1V-38 M18 1V-38" stroke="#594734" strokeWidth="6" strokeLinecap="round"/>
      <rect x="-23" y="-48" width="46" height="37" rx="3" fill="#ab8156" stroke="#674c34" strokeWidth="2.3"/>
      <path d="M-21-44H21 M-21-16H21" stroke="#d5a578" strokeWidth="1.2" opacity=".62"/>
      <rect x="-19" y="-43" width="38" height="27" rx="1" fill="#62573d" stroke="#745235"/>
      {art?<svg x="-16" y="-41" width="32" height="24" viewBox="0 0 240 180" overflow="hidden">
        <rect width="240" height="180" fill={sketchPaper(art.paper_color)}/>
        {strokes.map((stroke,index)=><polyline key={index} points={stroke.points.map(p=>p.join(",")).join(" ")}
          fill="none" stroke={sketchInk(stroke.color)} strokeWidth={Math.max(2,sketchWidth(stroke.width,stroke.opacity))} strokeOpacity={sketchOpacity(stroke.opacity)}
          strokeLinecap="round" strokeLinejoin="round"/>)}
      </svg>:<path d="M-9-34h18v9H-9z M-6-27l4-4 3 3 2-2 3 3" fill="none" stroke="#c2ad85" strokeWidth="1.25" opacity=".8"/>}
      <path d="M-24-49H24" stroke="#705239" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M-21-50H21" stroke="#d7aa7e" strokeWidth="1.4" strokeLinecap="round"/>
    </g>
  </g>;
});
