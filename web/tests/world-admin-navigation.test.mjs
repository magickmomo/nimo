import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const read=path=>readFileSync(new URL("../app/"+path,import.meta.url),"utf8");

test("public garden menu keeps visitor views and does not mount private tools",()=>{
  const controls=read("world/world-panel-controls.tsx");
  for(const name of ["Projects","Artworks","Oracle","Hide journal","Show journal","Journal & status"])assert.ok(controls.includes(name));
  assert.doesNotMatch(controls,/toggleDetails|world-details-toggle|WorldMessagesPanel|WorldMemoriesPanel|WorldNotesPanel|WorldRequestsPanel/);
  assert.match(read("world/page.tsx"),/onSelectObject=\{setSelectedObjectId\}/);
  const object=read("world/world-details-drawer.tsx");
  assert.match(object,/if\(!selectedObjectId\)return null/);
  assert.doesNotMatch(object,/ActionQueuePanel|hunger-rate|\/api\/world\/budget/);
});

test("Settings remains server-gated and owns the moved controls",()=>{
  assert.match(read("world/settings/page.tsx"),/if \(!passwordSession && !legacySession\) redirect\("\/login"\)/);
  const settings=read("world/settings/settings-controls.tsx");
  assert.match(settings,/<SettingsOwnerTools/);
  assert.match(settings,/<SettingsDiagnostics/);
  assert.match(settings,/Put Nimo to sleep/);
  assert.match(settings,/\/world\/settings\/social/);
  const diagnostics=read("world/settings/settings-diagnostics.tsx");
  for(const name of ["ActionQueuePanel","/api/world/hunger-rate","/api/world/budget"])assert.ok(diagnostics.includes(name));
  for(const name of ["Memories","Notes","Messages","Requests"])assert.ok(read("world/settings/settings-owner-tools.tsx").includes('"'+name+'"'));
  assert.match(read("admin-settings-link.tsx"),/pendingRequests>0/);
});
