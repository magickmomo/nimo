import assert from "node:assert/strict";
import { backup, DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getEncoding } from "js-tiktoken";
import { isolatedWorld, loadWorldWorker, sqliteAdapter } from "./isolated-world.mjs";

const paid = process.argv[2] === "paid";
const print = console.log.bind(console),
  send = globalThis.fetch;
const ceiling = 50000; // micro GBP. Price and FX buffer from src/api-budget.ts
let cost = 0,
  count = 0,
  maxInput = 0,
  stage = "start",
  pending = 0;
const tokenizer = getEncoding("o200k_base");
const branch = "refs/heads/experiment/action-evidence-266";
const dir = mkdtempSync(join(tmpdir(), "action-evidence-"));
const worker = await loadWorldWorker();
const { tick, LIVE_GARDEN_RULES: rules } = worker;
const outcomes = { normal: [-18, 35], reversed: [35, -18], equal: [20, 20], unknown: [-18, 35] };
const flags = { OPENAI_MODEL: "gpt-6-luna", OPENAI_API_KEY: "unused", COMPACT_CONTEXT: "true" };
const trial = {
  ...flags,
  STRUCTURED_THINKING: "true",
  REFLECTION_COMMITMENTS: "true",
  INTENTION_PROGRESS: "true",
  REFLECTION_FOLLOW_THROUGH: "true",
  ACTION_SEQUENCES: "true",
  INTEGRATED_ACTION_QUEUE: "true",
  FAST_ACTION_QUEUE: "true",
};
const results = [];
let decision = null;
console.log = (tag, value) => {
  if (tag === "NIMO_DECISION_OUTCOME") decision = JSON.parse(value);
};
console.warn = console.error = () => {};
const reply = (name, args) =>
  Response.json({ output: [{ type: "function_call", name, arguments: JSON.stringify(args) }] });
const mock = (action, fields = {}) =>
  reply("decide_turn", { now: { action, ...fields, goal: null, intentDisposition: "keep" }, next: [] });

async function setup(kind, order) {
  const { DB, sqlite } = isolatedWorld();
  const garden = kind === "garden";
  const goal = garden ? "Harvest the carrots" : "Improve fullness";
  sqlite.exec(
    "UPDATE world_settings SET hunger_rate=0; UPDATE world SET state=json_set(state,'$.emotions.hunger',0.6)",
  );
  const act = async (name, args) => {
    globalThis.fetch = async () => reply(name, { ...args, goal, intentDisposition: "keep" });
    const result = await tick({ ...flags, DB, ACTION_OUTCOME_MEMORY: "true" }, true);
    assert.equal(result.status, "ok");
    return result.toolOutcome;
  };
  if (garden) {
    sqlite.exec(`UPDATE world_position SET x=9,y=10;
      UPDATE garden_plots SET planted_at=1,watered_at=2,crop='carrot' WHERE id IN ('plot_001','plot_003');`);
    for (let i = 0; i < 9; i++) sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
    assert.match(await act("harvest_crop", { plotId: "plot_001" }), /Bag already full/);
    await act("travel_to_object", { objectId: "store_001" });
    await act("sell_item", { item: "wildflower" });
    assert.match(await act("confirm_sale", { quantity: 1 }), /freed 1 bag slot/);
    await act("travel_to", { x: 10, y: 11 });
    assert.match(await act("harvest_crop", { plotId: "plot_001" }), /HARVEST_CROP OK/);
    await act("travel_to", { x: 10, y: 12 });
  } else {
    const [red, amber] = outcomes[kind];
    Object.assign(rules.fruit.hungerDelta, { red: -red, amber: -amber });
    const insert = sqlite.prepare("INSERT INTO world_food_inventory(fruit) VALUES (?)");
    if (kind !== "unknown") {
      for (const fruit of order) insert.run(fruit);
      for (const fruit of order) assert.match(await act("eat_fruit", { fruit }), /^Ate/);
    }
    for (const fruit of order) insert.run(fruit);
  }
  for (const path of ["one.txt", "two.txt"])
    await act("write_document", { path, content: "A path in the garden." });
  sqlite
    .prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?,'$.emotions.hunger',?)")
    .run(goal, garden ? 0.2 : 0.76);
  const files = [];
  for (let i = 0; i < 4; i++) {
    const path = join(dir, "copy" + i);
    await backup(sqlite, path);
    files.push(path);
  }
  sqlite.close();
  return files;
}

function inspect(req, kind, arm, order) {
  const [system, body] = req.input.split("\n\n{");
  const ctx = JSON.parse("{" + body);
  const { observedActionHistory: facts, ...state } = ctx;
  assert.equal(ctx.currentBlockers, undefined);
  assert.equal(ctx.recentMemories.length, 0);
  assert.ok(!ctx.recentExperiences.some((e) => ["EAT_OK", "SELL_ITEM_OK", "WRITE_ERROR"].includes(e.action)));
  if (arm === "control" || kind === "unknown") assert.equal(facts, undefined);
  else if (kind === "garden") {
    assert.ok(facts.some((x) => x.includes("bag_full")) && facts.some((x) => x.startsWith("sell_item")));
  } else {
    const [r, a] = outcomes[kind];
    for (const [fruit, x] of [
      ["red", r],
      ["amber", a],
    ])
      assert.ok(facts.includes("eat_fruit(" + fruit + "): fullness " + (x > 0 ? "+" : "") + x + " (n=1)"));
  }
  if (kind !== "garden") {
    const choices = req.tools[0].parameters.properties.now.anyOf;
    assert.deepEqual(
      choices.find((x) => x.properties.action.enum[0] === "eat_fruit").properties.fruit.enum,
      order,
    );
    assert.doesNotMatch(
      JSON.stringify(state),
      /Ate (amber|red)|(?:raised|lowered) fullness|fullness [+-]\d/i,
    );
    assert.equal(state.needsPercent.fullness, 24);
  }
  return { system, state, tools: req.tools };
}

async function request(req) {
  assert.equal(req.model, "gpt-6-luna");
  assert.equal(req.tools.length, 1);
  assert.equal(req.tools[0].name, "decide_turn");
  req.store = false;
  const body = JSON.stringify(req);
  const estimate = tokenizer.encode(req.input).length + tokenizer.encode(JSON.stringify(req.tools)).length;
  assert.ok(estimate <= 5750, "token limit");
  const reserve = Math.ceil(((Buffer.byteLength(body) + 4096) * 0.1 + req.max_output_tokens * 0.5) * 1.25);
  assert.equal(req.max_output_tokens, 2200);
  if (count >= 72 || cost + reserve > ceiling) throw Error("cap");
  pending = reserve;
  count++;
  const response = await send("https://api.openai.com/v1/responses", {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
    body,
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  const data = await response.json();
  const { input_tokens: i, output_tokens: o } = data.usage;
  assert.ok(Number.isSafeInteger(i) && i > 0 && Number.isSafeInteger(o) && o >= 0);
  const charge = Math.ceil((i * 0.1 + o * 0.5) * 1.25);
  cost += charge;
  pending = 0;
  maxInput = Math.max(maxInput, i);
  assert.ok(charge <= reserve && i <= 6000);
  return Response.json(data);
}

async function run(path, kind, arm, order, probe) {
  const sqlite = new DatabaseSync(path),
    DB = sqliteAdapter(sqlite);
  const row = { kind, first: order[0], arm, steps: [], meal: null, gain: null, harvest: null };
  const garden = kind === "garden";
  const max = probe ? 1 : garden ? 6 : 3;
  let firstPayload, failed;
  try {
    for (let step = 1; step <= max; step++) {
      decision = null;
      globalThis.fetch = async (url, init) => {
        try {
          assert.equal(String(url), "https://api.openai.com/v1/responses");
          const req = JSON.parse(init.body);
          if (step === 1) firstPayload = inspect(req, kind, arm, order);
          if (probe || !paid) {
            const n = tokenizer.encode(req.input).length + tokenizer.encode(JSON.stringify(req.tools)).length;
            assert.ok(n <= 5750, "token limit");
            if (!paid) maxInput = Math.max(maxInput, n);
            return garden
              ? mock("harvest_crop", { plotId: "plot_003" })
              : mock("eat_fruit", { fruit: order[step - 1] });
          }
          return await request(req);
        } catch (e) {
          failed = e;
          throw e;
        }
      };
      const result = await tick({ ...trial, DB, ACTION_OUTCOME_MEMORY: arm }, true);
      if (failed) throw failed;
      if (!paid || probe) assert.equal(result.status, "ok");
      if (probe) {
        assert.ok(firstPayload);
        return firstPayload;
      }
      const name = decision?.tool ?? decision?.action ?? result.status;
      row.steps.push(name + (decision?.failed ? "!" : ""));
      if (result.status !== "ok") break;
      if (name === "eat_fruit" && !decision.failed) {
        const meal = JSON.parse(
          sqlite.prepare("SELECT outcome_json FROM episodic_memory ORDER BY event_id DESC LIMIT 1").get()
            .outcome_json,
        );
        row.meal ??= meal.fruit;
        if (meal.afterFullness > meal.beforeFullness) row.gain = step;
        if (!garden && row.gain) break;
      }
      if (garden && name === "harvest_crop" && !decision.failed) {
        row.harvest = step;
        break;
      }
    }
    results.push(row);
    print("PILOT_ROW", JSON.stringify(row), cost);
  } finally {
    sqlite.close();
  }
}

try {
  if (paid) {
    assert.equal(process.env.GITHUB_REF, branch);
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
    assert.ok(process.env.OPENAI_API_KEY);
  }
  // Two menu orders, alternate the starting arm, then repeat the primary contrast.
  const plan = [
    ["normal", 0],
    ["reversed", 0],
    ["reversed", 1],
    ["normal", 1],
    ["equal", 0],
    ["unknown", 1],
    ["unknown", 0],
    ["equal", 1],
    ["garden", 0],
    ["normal", 1],
    ["reversed", 1],
    ["reversed", 0],
    ["normal", 0],
    ["garden", 1],
  ];
  for (const [i, [kind, reverse]] of plan.entries()) {
    stage = kind + "-" + i;
    const order = reverse ? ["amber", "red"] : ["red", "amber"];
    const files = await setup(kind, order);
    const arms = i % 2 ? ["true", "control"] : ["control", "true"];
    const a = await run(files[0], kind, arms[0], order, true);
    const b = await run(files[1], kind, arms[1], order, true);
    assert.deepEqual(a, b);
    for (const [j, arm] of arms.entries()) await run(files[2 + j], kind, arm, order, false);
  }
} catch (e) {
  print(
    "PILOT_STOP",
    stage,
    paid ? (/^(cap|HTTP \d+|token limit)$/.test(e.message) ? e.message : e.name) : e.stack.slice(0, 650),
  );
  if (e.message !== "cap") process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
  print("PILOT_TOTAL", JSON.stringify({ paid, count, cost, pending, maxInput, completed: results.length }));
}
