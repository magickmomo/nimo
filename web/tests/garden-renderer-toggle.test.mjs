import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const compiled=ts.transpileModule(read("../lib/garden-renderer.ts"),{
  compilerOptions:{module:ts.ModuleKind.ESNext}
}).outputText;
const {gardenRendererUrl,usesThreeRenderer}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
test("original view is default; opt-in URLs work and switching preserves unrelated query and anchors",()=>{
  assert.equal(usesThreeRenderer(""),false);
  assert.equal(usesThreeRenderer("?renderer=other"),false);
  assert.equal(usesThreeRenderer("?renderer=three"),true);
  const before="https://nimos.garden/world?sample=1#map";
  assert.equal(gardenRendererUrl(before,true),"/world?sample=1&renderer=three#map");
  assert.equal(gardenRendererUrl(before.replace("#","&renderer=three#"),false),"/world?sample=1#map");
});
test("3D toggle lives in the garden header for both signed-out users and admins",()=>{
  const header=read("../app/admin-settings-link.tsx");
  const toggle=read("../app/world/garden-renderer-toggle.tsx");
  const three=read("../app/world/use-three-world.ts");
  assert.match(header,/\{pathname==="\/world"&&<GardenRendererToggle\/>\}\s*\{session\?\.authenticated/);
  assert.match(toggle,/aria-pressed=\{active\}/);
  assert.match(three,/if\(!active\)\{[\s\S]*?return;[\s\S]*?import\("\.\/three-world"\)/);
});
