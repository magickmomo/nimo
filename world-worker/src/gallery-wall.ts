import {isByGalleryWall,packGalleryInk,type GalleryArtwork} from "../../shared/world-model/gallery-wall";
import type {Point} from "../../shared/world-model/map-layout";

export {GALLERY_WALL_ID,isByGalleryWall} from "../../shared/world-model/gallery-wall";

const CHOICE_LIMIT=6;
type GalleryChoice={id:number;title:string};

export async function listGalleryChoices(db:D1Database,position:Point):Promise<GalleryChoice[]>{
  if(!isByGalleryWall(position))return [];
  try{
    const choices=await db.prepare(`SELECT id,title FROM nimo_sketches
    WHERE status='finished' AND id<>COALESCE((SELECT sketch_id FROM nimo_gallery_wall WHERE id=1),0)
    ORDER BY updated_at DESC,id ASC LIMIT ?`).bind(CHOICE_LIMIT).all<GalleryChoice>();
    return choices.results;
  }catch(error){
    if(/no such table: nimo_gallery_wall/i.test(String(error)))return [];
    throw error;
  }
}

export async function setGalleryArtwork(db:D1Database,position:Point,sketchId:number):Promise<string>{
  if(!isByGalleryWall(position))throw Error("Stand next to the gallery wall to hang a drawing");
  if(!Number.isSafeInteger(sketchId)||sketchId<1)throw Error("Choose a finished drawing");
  const result=await db.prepare(`INSERT INTO nimo_gallery_wall(id,sketch_id)
    SELECT 1,id FROM nimo_sketches WHERE id=? AND status='finished'
    ON CONFLICT(id) DO UPDATE SET sketch_id=excluded.sketch_id
    WHERE nimo_gallery_wall.sketch_id<>excluded.sketch_id
    RETURNING sketch_id`).bind(sketchId).first<{sketch_id:number}>();
  if(!result)throw Error("Choose a different finished drawing");
  return `Hung finished drawing #${result.sketch_id} on the gallery wall.`;
}

export async function galleryWallSnapshot(db:D1Database):Promise<GalleryArtwork|null>{
  // The singleton and sketch are each looked up by primary key. Keep private
  // notes, intentions, inspection reports and draft art out of the response.
  try{
    const row=await db.prepare(`SELECT s.id,s.title,s.paper_color,s.strokes_json
      FROM nimo_gallery_wall g JOIN nimo_sketches s ON s.id=g.sketch_id
      WHERE g.id=1 AND s.status='finished'`).first<Omit<GalleryArtwork,"ink">&{strokes_json:string}>();
    if(!row)return null;
    return {id:row.id,title:row.title,paper_color:row.paper_color,ink:packGalleryInk(JSON.parse(row.strokes_json))};
  }catch(error){
    if(error instanceof SyntaxError||/no such (?:table: nimo_gallery_wall|column: s\.paper_color)/i.test(String(error)))return null;
    throw error;
  }
}
