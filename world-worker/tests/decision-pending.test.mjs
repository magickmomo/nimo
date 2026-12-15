import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {isolatedWorld} from "../scripts/isolated-world.mjs";

test("the public pose signal reads only a recent, running decision and expires abandoned requests",async t=>{
  const {outputFiles}=await build({entryPoints:[new URL("../src/action-trace.ts",import.meta.url).pathname],
    bundle:true,write:false,format:"esm",platform:"node"});
  const {decisionPending,startTrace,finishTrace}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
  const {DB,sqlite}=isolatedWorld();
  t.after(()=>sqlite.close());
  assert.equal(await decisionPending(DB),false);
  const id=await startTrace(DB,"decide","private");
  assert.equal(await decisionPending(DB),true);
  await finishTrace(DB,id,"completed","private");
  assert.equal(await decisionPending(DB),false);
  await startTrace(DB,"decide","expired");
  sqlite.exec("UPDATE action_trace SET started_at='2020-01-01T00:00:00Z'");
  assert.equal(await decisionPending(DB),false);
  await startTrace(DB,"travel","walking");
  assert.equal(await decisionPending(DB),false);
});
