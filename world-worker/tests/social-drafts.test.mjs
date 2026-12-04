import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const dataModule=source=>"data:text/javascript;base64,"+Buffer.from(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString("base64");
const sketchModule=dataModule(read("../src/sketchbook.ts"));
const {listSocialDrafts,saveSocialDraft,socialDraftInput}=await import(dataModule(read("../src/social-drafts.ts").replace('from "./sketchbook";',`from "${sketchModule}";`)));
const sqlite=await import("node:sqlite").catch(()=>null);

test("social draft length handles emoji and whitespace",()=>{
 const family="👪";
 assert.equal(socialDraftInput(family.repeat(300),null).text,family.repeat(300));
 assert.throws(()=>socialDraftInput(family.repeat(301),null));
 assert.throws(()=>socialDraftInput("   ",null));
});

test("real SQLite saves at most one draft per UTC day and attaches only finished art",{skip:!sqlite},async()=>{
 const db=new sqlite.DatabaseSync(":memory:");
 try{
  const migration=read("../migrations/038_social_drafts.sql");
  db.exec(migration);db.exec(migration);
  db.exec("CREATE TABLE nimo_sketches(id INTEGER PRIMARY KEY,title TEXT,status TEXT,stroke_count INTEGER,strokes_json TEXT)");
  const stroke={points:[[0,0],[10,10]],color:"#ffffff",width:2};
  const insert=db.prepare("INSERT INTO nimo_sketches VALUES(?,?,?,?,?)");
  insert.run(1,"Blue fruit","finished",1,JSON.stringify([stroke]));
  insert.run(2,"Unfinished","drawing",1,JSON.stringify([stroke]));
  insert.run(3,"Blank","finished",0,"[]");
  const mock={prepare:sql=>({bind:(...args)=>({
   run:async()=>({meta:{changes:db.prepare(sql).run(...args).changes}}),
   all:async()=>({results:db.prepare(sql).all(...args)}),
   first:async()=>db.prepare(sql).get(...args)??null
  })})};
  const today=new Date("2026-12-05T00:00:00Z");
  await assert.rejects(saveSocialDraft(mock,today,{text:"Work in progress",sketchId:2}),/finished drawing/);
  await assert.rejects(saveSocialDraft(mock,today,{text:"Empty",sketchId:3}),/finished drawing/);
  await saveSocialDraft(mock,today,{text:"The tree was quiet today.",sketchId:1});
  await saveSocialDraft(mock,today,{text:"Do not overwrite",sketchId:null});
  await saveSocialDraft(mock,new Date("2026-12-06T00:00:00Z"),{text:"A thought",sketchId:null});
  const drafts=await listSocialDrafts(mock);
  assert.equal(drafts.length,2);
  assert.equal(drafts[0].text,"A thought");
  assert.equal(drafts[0].artwork,null);
  assert.equal(drafts[1].text,"The tree was quiet today.");
  assert.deepEqual(drafts[1].artwork,{id:1,title:"Blue fruit",strokes:[stroke]});
 }finally{db.close();}
});
