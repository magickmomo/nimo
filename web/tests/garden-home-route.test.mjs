import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import config from "../next.config.mjs";

test("the garden lives at the homepage and old garden links resolve there", async()=>{
  assert.match(readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8"),/export \{ default \} from "\.\/world\/page"/);
  assert.deepEqual(await config.redirects(),[{source:"/world",destination:"/",permanent:true}]);
  const account=readFileSync(new URL("../app/admin-settings-link.tsx",import.meta.url),"utf8");
  assert.match(account,/const onGarden = pathname === "\/"/);
  assert.match(account,/onGarden&&<GardenRendererToggle\/>/);
  assert.match(account,/window\.location\.replace\("\/"\)/);
});
