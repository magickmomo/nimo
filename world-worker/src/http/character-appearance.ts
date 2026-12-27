import {CHARACTER_HISTORY_LIMIT, DEFAULT_APPEARANCE, parseAppearance, parseVersionName,type CharacterHistory,type CharacterVersion} from "../../../shared/world-model/character-appearance";
import {json} from "./json-response";
type Row={id:string;name:string;created_at:string;appearance:string};
function version(row:Row):CharacterVersion{
  const appearance=parseAppearance(JSON.parse(row.appearance));if(!appearance)throw Error("Invalid stored appearance");
  return {id:row.id,name:row.name,createdAt:row.created_at,appearance};
}
async function history(db:D1Database):Promise<CharacterHistory>{
  const [active,rows]=await Promise.all([
    db.prepare("SELECT version_id FROM character_appearance_active WHERE singleton=1").first<{version_id:string|null}>(),
    db.prepare("SELECT id,name,created_at,appearance FROM character_appearance_versions ORDER BY created_at DESC,id DESC LIMIT ?").bind(CHARACTER_HISTORY_LIMIT).all<Row>()
  ]);
  return {activeId:active?.version_id??null,versions:rows.results.map(version)};
}
const activeSQL="INSERT INTO character_appearance_active(singleton,version_id) VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET version_id=excluded.version_id";
export async function characterAppearanceRequest(request:Request,db:D1Database,path:string):Promise<Response>{
  if(path==="/character-appearance"&&request.method==="GET"){
    // Public projection contains only active validated parameters.
    const row=await db.prepare("SELECT v.appearance FROM character_appearance_active a JOIN character_appearance_versions v ON v.id=a.version_id WHERE a.singleton=1").first<{appearance:string}>();
    return json({appearance:row?parseAppearance(JSON.parse(row.appearance))??DEFAULT_APPEARANCE:DEFAULT_APPEARANCE});
  }
  if(path!=="/character-appearance/owner")return json({error:"Method not allowed"},405);
  if(request.method==="GET")return json(await history(db));
  if(request.method!=="POST")return json({error:"Method not allowed"},405);
  const raw=await request.text();
  if(raw.length>4096)return json({error:"Appearance request too large"},413);
  let body:Record<string,unknown>|null;try{body=JSON.parse(raw);}catch{return json({error:"Invalid JSON"},400);}
  if(!body||typeof body!=="object")return json({error:"Invalid appearance request"},400);
  if(body.action==="save"){
    const appearance=parseAppearance(body.appearance),name=parseVersionName(body.name);
    if(!appearance||!name||typeof body.apply!=="boolean")return json({error:"Invalid appearance or name"},400);
    const id=crypto.randomUUID(),createdAt=new Date().toISOString();
    // Bound count within the same transaction. No silent deletion of old versions.
    const insert=db.prepare("INSERT INTO character_appearance_versions(id,name,created_at,appearance) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM character_appearance_versions) < ?").bind(id,name,createdAt,JSON.stringify(appearance),CHARACTER_HISTORY_LIMIT);
    // Only activate if insertion succeeded, even if a concurrent save filled capacity.
    const statements=[insert];
    if(body.apply)statements.push(db.prepare("INSERT INTO character_appearance_active(singleton,version_id) SELECT 1,id FROM character_appearance_versions WHERE id=? ON CONFLICT(singleton) DO UPDATE SET version_id=excluded.version_id").bind(id));
    const result=await db.batch(statements);
    if(result[0].meta.changes!==1)return json({error:"Version history is full"},409);
    return json(await history(db));
  }
  if(body.action==="apply"){
    if(body.id!==null&&(typeof body.id!=="string"||!/^[0-9a-f-]{36}$/.test(body.id)))return json({error:"Invalid version ID"},400);
    if(body.id!==null&&!await db.prepare("SELECT id FROM character_appearance_versions WHERE id=?").bind(body.id).first())return json({error:"Version not found"},404);
    await db.prepare(activeSQL).bind(body.id).run();
    return json(await history(db));
  }
  return json({error:"Unknown appearance action"},400);
}
