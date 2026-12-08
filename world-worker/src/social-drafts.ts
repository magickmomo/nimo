import {validateStrokes, type SketchStroke} from "./sketchbook";

const graphemes = new Intl.Segmenter(undefined,{granularity:"grapheme"});

export function socialDraftInput(text:unknown, sketchId:unknown) {
  if(typeof text!=="string" || !text.trim() || new TextEncoder().encode(text.trim()).length>3000 ||
      [...graphemes.segment(text.trim())].length>300) throw Error("Invalid social draft text");
  if(sketchId!==null && (typeof sketchId!=="number" || !Number.isSafeInteger(sketchId) || sketchId<1))
    throw Error("Invalid social draft sketch");
  return {text:text.trim(),sketchId};
}

export async function saveSocialDraft(db:D1Database, now:Date, input:ReturnType<typeof socialDraftInput>) {
  const {text,sketchId}=socialDraftInput(input.text,input.sketchId);
  const at=now.toISOString();
  const result=await db.prepare(`
    INSERT INTO social_drafts(draft_day,created_at,text,sketch_id)
    SELECT ?,?,?,? WHERE ? IS NULL OR EXISTS(
      SELECT 1 FROM nimo_sketches WHERE id=? AND status='finished' AND stroke_count>0
    )
    ON CONFLICT(draft_day) DO NOTHING
  `).bind(at.slice(0,10),at,text,sketchId,sketchId,sketchId).run();
  if(result.meta.changes===1) return;
  if(await db.prepare("SELECT 1 FROM social_drafts WHERE draft_day=?").bind(at.slice(0,10)).first())return;
  throw Error("Choose a finished drawing with visible artwork");
}

type DraftRow={draft_day:string;created_at:string;text:string;sketch_id:number|null;sketch_title:string|null;strokes_json:string|null;paper_color:string|null};

export async function listSocialDrafts(db:D1Database) {
  const rows=await db.prepare(`
    SELECT d.draft_day,d.created_at,d.text,s.id AS sketch_id,s.title AS sketch_title,s.strokes_json,s.paper_color
    FROM social_drafts d LEFT JOIN nimo_sketches s ON s.id=d.sketch_id AND s.status='finished'
    ORDER BY d.draft_day DESC LIMIT ?
  `).bind(14).all<DraftRow>();
  return rows.results.map(row=>{
    let artwork:{id:number;title:string;strokes:SketchStroke[];paper_color:string|undefined}|null=null;
    if(row.sketch_id!==null && row.strokes_json && row.sketch_title!==null) {
      try {
        const raw:unknown=JSON.parse(row.strokes_json);
        if(Array.isArray(raw)&&raw.length<=160&&raw.length>0){
          const strokes:SketchStroke[]=[];
          for(let i=0;i<raw.length;i+=8)strokes.push(...validateStrokes(raw.slice(i,i+8)));
          artwork={id:row.sketch_id,title:row.sketch_title,strokes,paper_color:row.paper_color??undefined};
        }
      }catch{/* A damaged attachment must not hide its draft. */}
    }
    return {day:row.draft_day,createdAt:row.created_at,text:row.text,artwork};
  });
}
