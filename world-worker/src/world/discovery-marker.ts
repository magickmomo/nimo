import {isWalkable,type Point} from "../../../shared/world-model/world-map";
import type {DiscoveryMarker,MarkerProposal} from "../../../shared/world-model/discovery-marker";
import {INSPECT_MARKER,PROPOSE_MARKER,type ActionMenu} from "../action-menu";

type Row={proposal_id:string;x:number;y:number;note:string;proposed_at:string;approved_at:string|null};
const select="SELECT proposal_id,x,y,note,proposed_at,approved_at FROM discovery_marker WHERE id=1";
export function readMarker(db:D1Database){return db.prepare(select).first<Row>();}
export function visibleMarker(row:Row|null):DiscoveryMarker|null{
  return row?.approved_at?{x:row.x,y:row.y,note:row.note,approvedAt:row.approved_at}:null;
}
export async function ownerMarker(db:D1Database){
  const row=await readMarker(db);
  const proposal:MarkerProposal|null=row&&!row.approved_at
    ?{id:row.proposal_id,x:row.x,y:row.y,note:row.note,proposedAt:row.proposed_at}:null;
  return {proposal,marker:visibleMarker(row)};
}
export function canNoticeMarker(position:Point,marker:Point){
  return Math.abs(position.x-marker.x)+Math.abs(position.y-marker.y)<=1;
}
export function withMarkerMenu(menu:ActionMenu,row:Row|null,at:Point,flowerPresent:boolean):ActionMenu{
  const marker=visibleMarker(row);
  const tool=marker?(canNoticeMarker(at,marker)?INSPECT_MARKER:null)
    :!row&&!flowerPresent&&isWalkable(at)?PROPOSE_MARKER:null;
  return {...menu,tools:tool&&menu.tools.length?[...menu.tools,tool]:menu.tools,
    discoveryMarker:marker?{status:"placed",at:{x:marker.x+1,y:marker.y+1}}
      :row?{status:"awaiting_approval",at:{x:row.x+1,y:row.y+1}}:undefined};
}
export function markerNote(input:unknown){
  if(typeof input!=="string"||!input.trim()||input.trim().length>180)throw Error("Use a short marker note (1–180 characters)");
  return input.trim();
}
export async function proposeMarker(db:D1Database,at:Point,note:string,now:Date){
  if(!isWalkable(at))throw Error("A marker needs an empty, visited tile");
  const row=await db.prepare(`INSERT INTO discovery_marker(id,proposal_id,x,y,note,proposed_at)
    SELECT 1,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM world_visited WHERE x=? AND y=?)
    AND NOT EXISTS(SELECT 1 FROM wildflower_patches WHERE x=? AND y=?)
    AND NOT EXISTS(SELECT 1 FROM ground_items WHERE kind='plant_pot' AND x=? AND y=?)
    ON CONFLICT(id) DO NOTHING RETURNING id`)
    .bind(crypto.randomUUID(),at.x,at.y,markerNote(note),now.toISOString(),at.x,at.y,at.x,at.y,at.x,at.y).first<{id:number}>();
  if(!row)throw Error("This tile is not available or a marker is already proposed or placed");
}
export async function reviewMarker(db:D1Database,id:string,approve:boolean,now:Date){
  const row=await (approve?db.prepare(`UPDATE discovery_marker SET approved_at=?
    WHERE id=1 AND proposal_id=? AND approved_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM wildflower_patches WHERE x=discovery_marker.x AND y=discovery_marker.y)
    AND NOT EXISTS(SELECT 1 FROM ground_items WHERE kind='plant_pot' AND x=discovery_marker.x AND y=discovery_marker.y)
    RETURNING id`).bind(now.toISOString(),id)
    :db.prepare("DELETE FROM discovery_marker WHERE id=1 AND proposal_id=? AND approved_at IS NULL RETURNING id").bind(id)).first<{id:number}>();
  return Boolean(row);
}
export async function inspectMarker(db:D1Database,position:Point){
  const marker=visibleMarker(await readMarker(db));
  if(!marker||!canNoticeMarker(position,marker))throw Error("Stand on or next to the placed marker to inspect it");
  return `Small stone cairn at (${marker.x+1}, ${marker.y+1}). This is the discovery marker you proposed and the owner approved.`;
}
