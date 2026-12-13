import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const source = readFileSync(
  new URL("../src/decision/repetition-summary.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { repetitionSummary } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled).toString("base64")
);

const ev = (action, content = "") => ({ kind: "tool", action, content });

test("counts activities over the window, newest first", () => {
  const history = [
    ev("INSPECT_OK", "unchanged"),
    ev("INSPECT_OK", "unchanged"),
    ev("INSPECT_OK", "changed"),
    ev("TRAVEL_OK"),
    ev("THINK"),
  ];
  const summary = repetitionSummary(history, ["inspect", "write_code_draft", "travel_to"]);
  assert.equal(summary.windowDecisions, 5);
  assert.deepEqual(summary.activityCounts, { investigating: 3, exploring: 1, reflecting: 1 });
  assert.deepEqual(summary.currentStreak, { activity: "investigating", count: 3 });
  assert.equal(summary.unchangedOrFailed, 2);
  assert.deepEqual(summary.unusedAvailableActivities, ["coding"]);
});

test("no streak is reported for varied behaviour", () => {
  const history = [ev("TRAVEL_OK"), ev("INSPECT_OK"), ev("EAT_OK")];
  assert.equal(repetitionSummary(history, []).currentStreak, null);
});

test("a multi-step drawing counts as one episode", () => {
  const history = [ev("SKETCH_FINISHED"), ev("SKETCH_DRAWN"), ev("SKETCH_STARTED"), ev("TRAVEL_OK")];
  const summary = repetitionSummary(history, []);
  assert.equal(summary.windowDecisions, 2);
  assert.deepEqual(summary.activityCounts, { drawing: 1, exploring: 1 });
});

test("system and unknown events are ignored; window is capped", () => {
  const history = [
    { kind: "system", action: "WAKE", content: "" },
    ...Array.from({ length: 30 }, () => ev("INSPECT_ERROR")),
  ];
  const summary = repetitionSummary(history, [], 20);
  assert.equal(summary.windowDecisions, 20);
  assert.equal(summary.unchangedOrFailed, 20);
});

test("summary never contains original event text", () => {
  const history = [ev("INSPECT_OK", "the secret tree at dawn, unchanged")];
  assert.ok(!JSON.stringify(repetitionSummary(history, [])).includes("secret"));
});
