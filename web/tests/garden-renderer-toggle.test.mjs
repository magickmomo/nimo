import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const compiled=ts.transpileModule(read("../lib/garden-renderer.ts"),{
  compilerOptions:{module:ts.ModuleKind.ESNext}
}).outputText;
const {gardenRendererUrl,usesThreeRenderer}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
test("3D is default; explicit original-map links work and unrelated URL fields survive",()=>{
  assert.equal(usesThreeRenderer(""),true);
  assert.equal(usesThreeRenderer("?renderer=svg"),false);
  assert.equal(usesThreeRenderer("?renderer=other"),true);
  assert.equal(usesThreeRenderer("?renderer=three"),true);
  const before="https://nimos.garden/world?sample=1#map";
  assert.equal(gardenRendererUrl(before,false),"/world?sample=1&renderer=svg#map");
  assert.equal(gardenRendererUrl(before.replace("#","&renderer=svg#"),true),"/world?sample=1#map");
});
test("3D toggle lives in the garden header for both signed-out users and admins",()=>{
  const header=read("../app/admin-settings-link.tsx");
  const toggle=read("../app/world/garden-renderer-toggle.tsx");
  const three=read("../app/world/use-three-world.ts");
  assert.match(header,/\{pathname==="\/world"&&<GardenRendererToggle\/>\}\s*\{session\?\.authenticated/);
  assert.match(toggle,/aria-pressed=\{active\}/);
  assert.match(three,/if\(!active\)\{[\s\S]*?return;[\s\S]*?import\("\.\/three-world"\)/);
});
