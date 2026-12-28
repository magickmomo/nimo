import {purchaseCost,purchaseResourceBlocker} from "../../shared/world-model/interaction-resources";
import {ActionBlocked,purchaseActionOutcome,type ActionOutcome} from "./turn/action-outcome";
/** A genuine, editable vector sketchbook: the model selects its own strokes.
 * No AI image endpoint and no generated SVG/HTML are accepted.
 */
import type {SketchStroke} from "../../shared/world-model/sketch-stroke";
import {compileDrawingProgram,programInput,programGroups,publicMarks,replacePlacement,relativePlacement,ProgramError,GROUP_LIMIT,type ProgramMark} from "./decision/drawing-program";
export type {SketchStroke} from "../../shared/world-model/sketch-stroke";
type Point=[number,number];
export const DEFAULT_SKETCH_PAPER="#faf5e9";
export function validatePaper(value:unknown){
 if(typeof value!=="string"||!/^#[0-9a-f]{6}$/i.test(value))throw Error("Paper colour must be #RRGGBB");
 return value.toLowerCase();
}
function quadratic([start,control,end]:Point[]):Point[]{
 return Array.from({length:13},(_,i)=>{
  const t=i/12,u=1-t;
  return [0,1].map(axis=>Math.round(u*u*start[axis]+2*u*t*control[axis]+t*t*end[axis])) as Point;
 });
}

export type Sketch={id:number;title:string;intention:string;status:"drawing"|"finished"|"abandoned";strokes_json:string;stroke_count:number;paper_color:string;created_at:string;updated_at:string;finished_at:string|null;inspection?:string|null;inspected_at?:string|null};
const CANVAS_WIDTH=240,CANVAS_HEIGHT=180;
export function validateStrokes(value:unknown):SketchStroke[]{
 if(!Array.isArray(value)||value.length<1||value.length>8)throw Error("Draw 1–8 strokes per action");
 return value.map((raw:unknown)=>{
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Invalid stroke");
  const s=raw as Record<string,unknown>;
  if(s.media!=null&&s.media!=="pencil"&&s.media!=="brush"&&s.media!=="eraser")throw Error("Choose pencil, brush or eraser");
  if(s.shape!=null&&s.shape!=="line"&&s.shape!=="curve"&&s.shape!=="polygon"&&s.shape!=="ellipse")throw Error("Choose line, curve, polygon or ellipse");
  if(s.shape==="curve"&&(!Array.isArray(s.points)||s.points.length!==3))throw Error("A curve needs [start, control, end]");
  if(!Array.isArray(s.points)||s.points.length<2||s.points.length>24)throw Error("Each stroke needs 2–24 points");
  if(s.shape==="polygon"&&s.points.length<3)throw Error("A polygon needs 3–24 vertices");
  if(s.shape==="ellipse"&&s.points.length!==2)throw Error("An ellipse needs two bounding corners");
  const points=s.points.map((p:unknown)=>{
   if(!Array.isArray(p)||p.length!==2||!p.every(n=>typeof n==="number"&&Number.isInteger(n)&&n>=0&&n<=240))
    throw Error("Invalid stroke coordinates");
   if(p[1]>CANVAS_HEIGHT)throw Error("Y coordinate outside canvas");
   return [p[0],p[1]] as [number,number];
  });
  if(typeof s.color!=="string"||!/^#[0-9a-fA-F]{6}$/.test(s.color))throw Error("Colour must be #RRGGBB");
  const brush=s.media==="brush",eraser=s.media==="eraser",filled=s.shape==="polygon"||s.shape==="ellipse";
  if(eraser&&filled)throw Error("Use line or curve for erasing");
  if(s.shape==="ellipse"&&(points[0][0]===points[1][0]||points[0][1]===points[1][1]))throw Error("Ellipse corners must span both axes");
  if(s.opacity!=null&&(typeof s.opacity!=="number"||!Number.isFinite(s.opacity)||s.opacity<0||s.opacity>1))throw Error("Opacity must be 0–1");
  const opacity=typeof s.opacity==="number"?Math.round(s.opacity*100)/100:brush ? .58 : undefined;
  const maxWidth=eraser?32:brush?16:8;
  if(typeof s.width!=="number"||!Number.isInteger(s.width)||s.width<1||s.width>maxWidth)
   throw Error(eraser?"Eraser width must be 1–32":brush?"Brush width must be 1–16":"Pencil width must be 1–8");
  return {points:s.shape==="curve"?quadratic(points):points,color:s.color.toLowerCase(),width:s.width,
   ...(filled?{shape:s.shape as "polygon"|"ellipse"}:{}),
   ...(brush?{media:"brush" as const}:eraser?{media:"eraser" as const}:{}),
   ...(opacity!==undefined?{opacity}:{})};
 });
}
export async function sketchbookSnapshot(db:D1Database,includeDrawings=false,allDrawings=false,includePrograms=false){
 const owned=await db.prepare("SELECT owned_at,(SELECT sketch_id FROM nimo_gallery_wall WHERE id=1) AS displayedId FROM nimo_sketchbook WHERE id=1").first<{owned_at:string;displayedId:number|null}>();
 if(!owned)return {owned:false,drawings:[],active:null,displayedId:null};
 const result=await db.prepare(`SELECT s.id,s.title,s.intention,s.status,s.strokes_json,s.stroke_count,s.paper_color,s.created_at,s.updated_at,s.finished_at,
 i.description AS inspection,i.inspected_at
 FROM nimo_sketches s LEFT JOIN nimo_artwork_inspections i ON i.sketch_id=s.id AND i.status='completed'
 ORDER BY s.updated_at DESC,s.id ASC LIMIT ?`).bind(allDrawings?2147483647:60).all<Sketch>();
 const drawings=result.results.map(s=>({...s,strokes:includeDrawings?(includePrograms&&s.status==="drawing"?JSON.parse(s.strokes_json) as ProgramMark[]:publicMarks(JSON.parse(s.strokes_json))):undefined,strokes_json:undefined}));
 return {owned:true,ownedAt:owned.owned_at,displayedId:owned.displayedId,drawings,active:drawings.find(s=>s.status==="drawing")??null};
}

export type SketchFilter="all"|"finished"|"drawing"|"abandoned";
/** Numbered server-side pagination supports direct page access, First and Last. */
export async function sketchbookPage(db:D1Database,status:SketchFilter="all",pageNumber=1,pageSize=32){
 if(!["all","finished","drawing","abandoned"].includes(status))throw Error("Invalid artwork filter");
 if(!Number.isSafeInteger(pageNumber)||pageNumber<1||pageNumber>100000)throw Error("Invalid artwork page");
 if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>48)throw Error("Invalid page size");
 const owned=await db.prepare("SELECT owned_at FROM nimo_sketchbook WHERE id=1").first<{owned_at:string}>();
 const emptyCounts={all:0,finished:0,drawing:0,abandoned:0};
 if(!owned)return {owned:false,drawings:[],page:1,pageSize,totalPages:0,counts:emptyCounts};
 const totals=await db.prepare("SELECT status,COUNT(*) AS n FROM nimo_sketches GROUP BY status").all<{status:Sketch["status"];n:number}>();
 const counts={...emptyCounts};
 for(const row of totals.results){counts[row.status]=row.n;counts.all+=row.n;}
 const totalPages=Math.ceil(counts[status]/pageSize);
 const page=totalPages===0?1:Math.min(pageNumber,totalPages);
 const offset=(page-1)*pageSize;
 const query=`SELECT s.id,s.title,s.intention,s.status,s.strokes_json,s.stroke_count,s.paper_color,s.created_at,s.updated_at,s.finished_at,
 i.description AS inspection,i.inspected_at
 FROM nimo_sketches s LEFT JOIN nimo_artwork_inspections i ON i.sketch_id=s.id AND i.status='completed'
 ${status==="all"?"":"WHERE s.status=?"}
 ORDER BY s.id DESC LIMIT ? OFFSET ?`;
 const params:(string|number)[]=status==="all"?[pageSize,offset]:[status,pageSize,offset];
 const result=await db.prepare(query).bind(...params).all<Sketch>();
 return {owned:true,ownedAt:owned.owned_at,
   drawings:result.results.map(row=>({...row,strokes:publicMarks(JSON.parse(row.strokes_json)),strokes_json:undefined})),
   page,pageSize,totalPages,counts};
}

export async function buySketchbookResult(db:D1Database,sourceKey:string){
 const existing=await db.prepare("SELECT owned_at FROM nimo_sketchbook WHERE id=1").first();
 if(existing)return {message:"Already own the sketchbook; no coins deducted",success:false,
  outcome:{action:"buy_item",target:"sketchpad",result:"blocked",condition:"already_owned"} satisfies ActionOutcome};
 const state=await db.prepare("SELECT coins,inspected_at FROM vending_state WHERE id=1").first<{coins:number;inspected_at:string|null}>();
 if(!state?.inspected_at)throw Error("Inspect the vending machine first");
 const price=purchaseCost("sketchpad")!.coins,b=purchaseResourceBlocker("sketchpad",state.coins);
 if(b)throw new ActionBlocked(`Sketchbook costs ${price} coins`,
   {action:"buy_item",target:"sketchpad",result:"blocked",condition:b.reason,missing:b.missing});
 const result=await db.batch([
  db.prepare(`INSERT OR IGNORE INTO nimo_sketchbook(id,owned_at,purchase_key)
    SELECT 1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),?
    WHERE (SELECT coins FROM vending_state WHERE id=1)>=?`).bind(sourceKey,price),
  db.prepare("UPDATE vending_state SET coins=coins-? WHERE id=1 AND coins>=? AND changes()=1").bind(price,price)
 ]);
 if(result[0].meta.changes!==1||result[1].meta.changes!==1)throw Error("Sketchbook purchase conflict");
 return {message:`Bought a sketchbook for ${price} coins. You can now plan and draw your own art.`,
  success:true,outcome:purchaseActionOutcome("sketchpad",price,0)};
}
export async function buySketchbook(db:D1Database,sourceKey:string){
 return (await buySketchbookResult(db,sourceKey)).message;
}
// Titles are display names, never artwork identity. Count all saved sketches
// (including unfinished/abandoned ones), with stable numbering across sessions.
const artworkNameKey=(name:string)=>name.replace(/[A-Z]/g,c=>c.toLowerCase());
function numberedArtworkTitle(name:string){
 const m=name.match(/^(.+) \(([1-9][0-9]*)\)$/);
 if(!m)return;
 const iteration=Number(m[2]);
 if(iteration>=2&&Number.isSafeInteger(iteration))return {base:m[1],iteration};
}
async function artworkTitleFamily(db:D1Database,base:string){
 const pattern=base.replace(/[\\%_]/g,c=>"\\"+c)+" (%)";
 const rows=await db.prepare("SELECT title FROM nimo_sketches WHERE title=? COLLATE NOCASE OR title LIKE ? ESCAPE char(92) ORDER BY id ASC")
  .bind(base,pattern).all<{title:string}>();
 return rows.results.map(row=>row.title).filter(title=>artworkNameKey(title)===artworkNameKey(base)||
  artworkNameKey(numberedArtworkTitle(title)?.base??"")===artworkNameKey(base));
}
export async function nextArtworkTitle(db:D1Database,requested:string){
 let base=requested.trim();
 const explicit=numberedArtworkTitle(base);
 let family:string[]|undefined;
 if(explicit){
  const existing=await artworkTitleFamily(db,explicit.base);
  if(existing.some(title=>artworkNameKey(title)===artworkNameKey(explicit.base))){base=explicit.base;family=existing;}
 }
 family??=await artworkTitleFamily(db,base);
 if(!family.length)return base;
 const first=family.find(title=>artworkNameKey(title)===artworkNameKey(base));
 // Retain the first artwork's spelling. Use the highest iteration, not a
 // count, so gaps/imports cannot recycle a previously allocated suffix.
 if(!first)return base;
 base=first;
 let last=1;
 for(const title of family){
  const numbered=numberedArtworkTitle(title);
  if(numbered&&artworkNameKey(numbered.base)===artworkNameKey(base))last=Math.max(last,numbered.iteration);
 }
 if(!Number.isSafeInteger(last+1))throw Error("Artwork title iteration limit");
 return base+" ("+(last+1)+")";
}

export async function beginSketchResult(db:D1Database,title:string,intention:string,paper?:unknown){
 const paperColor=paper==null?DEFAULT_SKETCH_PAPER:validatePaper(paper);
 if(!title.trim()||!intention.trim()||title.length>100||intention.length>300)throw Error("Sketch title and intention required");
 if(!(await db.prepare("SELECT id FROM nimo_sketchbook WHERE id=1").first()))throw Error("Sketchbook not owned");
 if(await db.prepare("SELECT id FROM nimo_sketches WHERE status='drawing'").first())throw Error("Finish or abandon the current sketch first");
 // Verify the saved row directly: D1's mutation result and RETURNING can be
 // misleading when audit triggers also write revision history.
 const assignedTitle=await nextArtworkTitle(db,title);
 const previous=await db.prepare("SELECT COALESCE(MAX(id),0) AS id FROM nimo_sketches").first<{id:number}>();
 await db.prepare("INSERT INTO nimo_sketches(title,intention,paper_color) VALUES(?,?,?)")
  .bind(assignedTitle,intention.trim(),paperColor).run();
 const inserted=await db.prepare("SELECT id FROM nimo_sketches WHERE id>? AND title=? AND intention=? AND status='drawing' ORDER BY id DESC LIMIT 1")
  .bind(previous?.id??0,assignedTitle,intention.trim()).first<{id:number}>();
 if(!inserted)throw Error("Could not create sketch");
 return {id:inserted.id,title:assignedTitle,message:"Started sketch: "+assignedTitle+". Paper "+paperColor+". Intention: "+intention.trim()};
}
export async function beginSketch(db:D1Database,title:string,intention:string,paper?:unknown){
 return (await beginSketchResult(db,title,intention,paper)).message;
}
export async function drawStrokes(db:D1Database,sketchId:number,input:unknown){
 if(!Number.isSafeInteger(sketchId)||sketchId<1)throw Error("Invalid sketch");
 const strokes=validateStrokes(input);
 const current=await db.prepare("SELECT id,strokes_json,stroke_count FROM nimo_sketches WHERE id=? AND status='drawing'")
  .bind(sketchId).first<Pick<Sketch,"id"|"strokes_json"|"stroke_count">>();
 if(!current)throw Error("Sketch not active");
 if(current.stroke_count+strokes.length>160)throw Error("Sketch limit of 160 strokes reached; finish or abandon");
 const combined=[...(JSON.parse(current.strokes_json) as SketchStroke[]),...strokes];
 const serialized=JSON.stringify(combined);
 await db.prepare(`UPDATE nimo_sketches SET strokes_json=?,stroke_count=?,
 updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='drawing' AND stroke_count=? AND strokes_json=?`)
 .bind(serialized,combined.length,sketchId,current.stroke_count,current.strokes_json).run();
 const saved=await db.prepare("SELECT stroke_count,strokes_json FROM nimo_sketches WHERE id=?")
  .bind(sketchId).first<{stroke_count:number;strokes_json:string}>();
 if(!saved || saved.stroke_count!==combined.length || saved.strokes_json!==serialized)
  throw Error("Sketch changed; retry with current version");
 const brushes=strokes.filter(stroke=>stroke.media==="brush").length;
 const media=strokes.some(s=>s.shape||s.media==="eraser")?"drawing marks":brushes===0?"pencil strokes":brushes===strokes.length?"brush strokes":"pencil and brush strokes";
 return "Added "+strokes.length+" "+media+" to sketch #"+sketchId+"; total "+combined.length+".";
}
async function activeSketch(db:D1Database,id:number){
 if(!Number.isSafeInteger(id)||id<1)throw Error("Invalid sketch ID");
 const current=await db.prepare("SELECT id,strokes_json,stroke_count,paper_color FROM nimo_sketches WHERE id=? AND status='drawing'")
  .bind(id).first<Pick<Sketch,"id"|"strokes_json"|"stroke_count"|"paper_color">>();
 if(!current)throw Error("Sketch not active");
 return current;
}

/** A named program group is persisted inline with its marks. The first mark
 * owns the validated recipe; public projections strip this authoring metadata.
 * One CAS update commits the entire group, retaining the original layer order.
 */
export async function drawProgram(db:D1Database,id:number,groupName:unknown,input:unknown){
 const {group,source}=programInput(groupName,input);
 const current=await activeSketch(db,id);
 const marks=JSON.parse(current.strokes_json) as ProgramMark[];
 const groups=programGroups(marks),existing=groups.find(g=>g.name===group);
 const [command,...args]=source.split(/\s+/);
 const error=(message:string):never=>{throw new ProgramError(message);};
 const prior=async(rawId:string|undefined)=>{
   if(!rawId||!/^\d+$/.test(rawId)||!Number.isSafeInteger(Number(rawId))||Number(rawId)<1)error("Use a known sketch ID.");
   const row=await db.prepare("SELECT strokes_json FROM nimo_sketches WHERE id=? AND status='finished'").bind(Number(rawId)).first<{strokes_json:string}>();
   if(!row)return error("Finished source sketch unavailable.");
   return programGroups(JSON.parse(row.strokes_json));
 };
 if(command==="list"){
   if(args.length!==1)error("Use list sketchId.");
   const found=await prior(args[0]);
   return {changed:false,marks:0,message:"Reusable groups in sketch #"+Number(args[0])+": "+(found.map(g=>g.name+" ("+g.marks+" marks)").join(", ")||"none"),list:true};
 }
 if(command==="read"){
   if(!existing||args.length>1||args.length===1&&!/^\d{1,4}$/.test(args[0]))return error("Use read with an existing group and optional character offset.");
   const offset=args.length?Number(args[0]):0;
   if(offset>=existing.source.length)return error("Read offset exceeds the recipe length.");
   return {changed:false,marks:0,message:"Read group "+group+" on sketch #"+id+" at offset "+offset+".",read:true};
 }
 let next:ProgramMark[]=[];
 const remove=command==="remove";
 if(remove){
   if(args.length||!existing)error("Use remove with an existing group.");
 }else{
   let recipe=source;
   if(command==="relative"){
     const [_name,...position]=source.split(/\r?\n/)[0].trim().split(/\s+/).slice(1);
     const anchor=groups.find(g=>g.name===_name);
     if(!anchor)return error("Relative placement requires an existing group.");
     recipe=relativePlacement(source,anchor.source,position);
   }else if(command==="transform"){
     if(!existing)return error("Transform requires an existing group.");
     recipe=replacePlacement(existing.source,args);
   }else if(command==="copy"){
     if(args.length!==6)error("Use copy sketchId group x y scale angle.");
     const found=(await prior(args[0])).find(g=>g.name===args[1]);
     if(!found)return error("Reusable source group unavailable.");
     recipe=replacePlacement(found.source,args.slice(2));
   }
   if(!existing&&groups.length>=GROUP_LIMIT)error("Sketch has reached the 12-group limit.");
   const compiled=compileDrawingProgram(recipe);
   // Validate generated primitives using the same storage boundary.
   next=compiled.marks.flatMap(mark=>validateStrokes([mark])).map((mark,i)=>({...mark,programGroup:group,...(i===0?{programSource:compiled.source}:{})}));
 }
 const index=marks.findIndex(m=>m.programGroup===group);
 const combined=index<0?[...marks,...next]:[...marks.slice(0,index),...next,...marks.slice(index).filter(m=>m.programGroup!==group)];
 if(combined.length>160)error("Sketch limit of 160 marks; simplify or remove a group.");
 const serialized=JSON.stringify(combined);
 if(serialized===current.strokes_json)error("Group unchanged; no marks saved.");
 await db.prepare(`UPDATE nimo_sketches SET strokes_json=?,stroke_count=?,
   updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='drawing' AND strokes_json=? AND stroke_count=?`)
   .bind(serialized,combined.length,id,current.strokes_json,current.stroke_count).run();
 const saved=await activeSketch(db,id);
 if(saved.strokes_json!==serialized||saved.stroke_count!==combined.length)error("Sketch changed; retry with current version.");
 return {changed:true,marks:next.length,message:remove?"Removed group "+group+" from sketch #"+id+"; total "+combined.length+".":`Added ${next.length} drawing marks to sketch #${id}; total ${combined.length}. Group ${group} ${existing?"revised":"created"}.`};
}

export async function setSketchPaper(db:D1Database,id:number,paper:unknown){
 const color=validatePaper(paper),current=await activeSketch(db,id);
 if(current.paper_color===color)return "Paper is already "+color+".";
 await db.prepare(`UPDATE nimo_sketches SET paper_color=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
   WHERE id=? AND status='drawing' AND paper_color=?`).bind(color,id,current.paper_color).run();
 if((await activeSketch(db,id)).paper_color!==color)throw Error("Sketch changed; retry with current version");
 return "Changed sketch #"+id+" paper to "+color+"; existing strokes kept.";
}
export async function undoSketchStroke(db:D1Database,id:number){
 const current=await activeSketch(db,id);
 const marks=JSON.parse(current.strokes_json) as ProgramMark[];
 const removed=marks.pop();
 if(!removed)throw Error("The page is empty; no stroke to undo");
 // A procedural group is one authoring operation; never leave half a recipe.
 const remaining=removed.programGroup?marks.filter(m=>m.programGroup!==removed.programGroup):marks;
 const saved=JSON.stringify(remaining);
 await db.prepare(`UPDATE nimo_sketches SET strokes_json=?,stroke_count=?,
   updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='drawing' AND strokes_json=?`)
  .bind(saved,remaining.length,id,current.strokes_json).run();
 if((await activeSketch(db,id)).strokes_json!==saved)throw Error("Sketch changed; retry with current version");
 return removed.programGroup?"Undid group "+removed.programGroup+" on sketch #"+id+"; "+remaining.length+" remaining.":"Undid the last "+(removed.media??"pencil")+" stroke on sketch #"+id+"; "+remaining.length+" remaining.";
}
/** Describe the actual saved marks, without a paid model call or a guess at what they depict. */
export async function reviewSketch(db:D1Database,id:number){
 const page=await activeSketch(db,id);
 const strokes=JSON.parse(page.strokes_json) as SketchStroke[];
 const intro="Sketch #"+id+" on "+page.paper_color+": ";
 if(!strokes.length)return intro+"blank.";
 const counts=strokes.filter(stroke=>stroke.media==="brush"&&!stroke.shape).length;
 const shapes=strokes.filter(stroke=>stroke.shape).length,erasers=strokes.filter(stroke=>stroke.media==="eraser").length;
 const colours=[...new Set(strokes.map(stroke=>stroke.color))].slice(0,4);
 const bounds=[CANVAS_WIDTH,CANVAS_HEIGHT,0,0];
 for(const stroke of strokes)for(const [x,y] of stroke.points){
  bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
  bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
 }
 const last=strokes[strokes.length-1];
 return intro+((strokes.length-counts-shapes-erasers)+" pencil, "+counts+" brush"+(shapes?", "+shapes+" filled shapes":"")+(erasers?", "+erasers+" eraser":"")+"; colours "+colours.join(", ")+
  "; stroke points span ("+bounds[0]+","+bounds[1]+")–("+bounds[2]+","+bounds[3]+"). Last: "+
  (last.shape??last.media??"pencil")+" "+last.color+" from ("+last.points[0].join(",")+") to ("+last.points[last.points.length-1].join(",")+").");
}
export async function closeSketch(db:D1Database,id:number,status:"finished"|"abandoned"){
 if(!Number.isSafeInteger(id)||id<1)throw Error("Invalid sketch ID");
 await db.prepare(`UPDATE nimo_sketches SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
 finished_at=CASE WHEN ?='finished' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END
 WHERE id=? AND status='drawing' AND (stroke_count>0 OR ?='abandoned')`).bind(status,status,id,status).run();
 const saved=await db.prepare("SELECT status,stroke_count FROM nimo_sketches WHERE id=?")
  .bind(id).first<{status:string;stroke_count:number}>();
 if(!saved || saved.status!==status || (status==="finished" && saved.stroke_count===0))
  throw Error("No active nonempty sketch to finish; abandon blank pages");
 return status==="finished"?"Finished drawing #"+id:"Abandoned sketch #"+id;
}
