import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");

test("fast refresh supplies public activity events without needing private traces",()=>{
 const worker=read("../src/http/world-router.ts");
 const stage=read("../../web/app/world/world-stage.tsx");
 assert.match(worker,/events:await publicEvents\(env\.DB,24\)/);
 assert.match(stage,/events:data\.events\?\?\[\]/);
 assert.doesNotMatch(stage,/data\.actionTrace/);
});
