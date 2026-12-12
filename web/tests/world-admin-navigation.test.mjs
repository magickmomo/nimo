import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const read=path=>readFileSync(new URL("../app/"+path,import.meta.url),"utf8");

test("garden menu keeps visitor views and only mounts Messages for admins",()=>{
  const controls=read("world/world-panel-controls.tsx");
  for(const name of ["Projects","Artworks","Oracle","Hide activity log","Show activity log","Activity log"])assert.ok(controls.includes(name));
  const topbar=controls.split('className="world-topbar"')[1].split("</div>")[0];
  const order=[...topbar.matchAll(/>(Artworks|Journal|Messages|Oracle|Projects)<\/(?:a|button)>/g)].map(m=>m[1]);
  assert.deepEqual(order,["Artworks","Journal","Messages","Oracle","Projects"]);
  assert.match(topbar,/>Oracle<\/button>\s*\{oracleQuota/);
  assert.doesNotMatch(controls,/toggleDetails|world-details-toggle|WorldMemoriesPanel|WorldNotesPanel|WorldRequestsPanel/);
  assert.match(controls,/\{isOwner&&<button[^\n]*>Messages<\/button>\}/);
  assert.match(controls,/\{isOwner&&messagesOpen&&<WorldMessagesPanel/);
  assert.match(read("world/page.tsx"),/<WorldPanelControls isOwner=\{isOwner\}/);
  assert.match(read("world/world-stage.tsx"),/<WorldObjectCard/);
  const object=read("world/world-object-card.tsx");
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
  for(const name of ["Memories","Notes","Requests"])assert.ok(read("world/settings/settings-owner-tools.tsx").includes('"'+name+'"'));
  assert.doesNotMatch(read("world/settings/settings-owner-tools.tsx"),/WorldMessagesPanel|"Messages"/);
  assert.match(read("admin-settings-link.tsx"),/pendingRequests>0/);
});
