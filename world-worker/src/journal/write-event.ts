export async function log(db: D1Database, kind: string, content: string, action: string | null = null):Promise<number> {
  const row=await db.prepare("INSERT INTO events(kind,content,action) VALUES(?,?,?) RETURNING id")
    .bind(kind, content.slice(0, 3000), action).first<{id:number}>();
  if(!row)throw Error("Event could not be recorded");
  return row.id;
}
