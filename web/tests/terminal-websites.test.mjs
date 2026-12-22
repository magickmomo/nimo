import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
test("Terminal exposes Websites from its card and object menu, only to an owner",()=>{
  const card=read("../app/world/world-object-card.tsx");
  const stage=read("../app/world/world-stage.tsx");
  assert.match(card,/const showWebsites=isOwner&&object.kind==="terminal"/);
  assert.equal((card.match(/showWebsites&&<button[^>]+onClick=\{\(\)=>onView\("websites"\)\}/g)||[]).length,2);
  assert.match(card,/showWebsites&&view==="websites"&&<TerminalWebsites\/>/);
  assert.match(stage,/<WorldObjectCard data=\{data\} isOwner=\{isOwner\}/);
});
test("website links use the fixed Pages origin rather than a supplied URL, safe external navigation and owner-only proxy",()=>{
  const tab=read("../app/world/terminal-websites.tsx");
  const route=read("../app/api/world/websites/route.ts");
  assert.match(tab,/fetch\("\/api\/world\/websites"/);
  assert.match(tab,/url:"https:\/\/hello-nimo.github.io\/"\+site.slug\+"\/"/);
  assert.match(tab,/target="_blank" rel="noopener noreferrer"/);
  assert.match(tab,/No websites published yet/);
  assert.match(tab,/Couldn’t load Nimo’s websites/);
  assert.match(route,/if\(!await hasOwnerSession\(request\)\)return NextResponse.json/);
  assert.match(route,/Cache-Control":"private, no-store"/);
});
