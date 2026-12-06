import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const read=(path)=>fs.readFileSync(fileURLToPath(new URL(path,import.meta.url)),"utf8");

test("live world routes newer reasoning models through structured Responses",()=>{
  const worker=read("../../world-worker/src/decision/decide.ts");
  assert.match(worker,/env\.OPENAI_MODEL \|\| "gpt-6-luna"/);
  assert.match(worker,/requestDecision\(env,model,payload,reasoningModel,onUsage\)/);
  const provider=read("../../world-worker/src/decision/native-response.ts");
  assert.match(provider,/reasoning:\{effort:"low"\}/);
  assert.match(provider,/max_output_tokens:2200/);
  assert.match(provider,/tools, tool_choice:"required", parallel_tool_calls:false/);
  assert.match(provider,/native\?"responses":"chat\/completions"/);
  assert.match(provider,/data\.output\?\.filter\(o=>o\.type==="function_call"\)/);
});

test("world export is owner authenticated and reads durable history, not snapshot only",()=>{
  const route=read("../app/api/world/export/route.ts");
  const page=read("../app/world/world-journal-panel.tsx");
  const worker=read("../../world-worker/src/http/world-router.ts");
  const session=read("../lib/world-owner-session.ts");
  assert.match(route,/if\(!\(await hasOwnerSession\(req\)\)\)/);
  assert.match(session,/return await hasLegacyOwnerSession\(req\) \|\| await hasBetterAuthOwnerSession\(req\)/);
  assert.match(route,/headers:\{Authorization:"Bearer "\+secret\}/);
  assert.doesNotMatch(route,/x-world-owner-token/);
  assert.match(route,/Cache-Control":"private, no-store"/);
  assert.match(page,/isOwner && <select className="world-journal-export"/);
  assert.match(page,/Export log/);
  assert.match(worker,/path === "\/export"/);
  const ledgerSource=read("../../world-worker/src/journal/export-ledger.ts");
  for(const ledger of ["events","action_trace","world_rewards","object_observations"]) {
    assert.ok(ledgerSource.includes("FROM "+ledger),ledger);
  }
});
