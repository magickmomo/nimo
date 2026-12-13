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
const ceiling = paid ? Number(process.env.PILOT_MICRO_GBP) : 0; // micro GBP. Price and FX buffer from src/api-budget.ts
let cost = 0,
  count = 0,
  maxInput = 0,
  stage = "start",
  pending = 0;
const tokenizer = getEncoding("o200k_base");
const branch = "refs/heads/experiment/phase2-harvest-267";
const dir = mkdtempSync(join(tmpdir(), "action-evidence-"));
const worker = await loadWorldWorker();
const { tick } = worker;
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
// Keep the world clock independent of model latency and arm order.
const Clock = Date;
const startAt = Clock.now();
let time = startAt;
globalThis.Date = class extends Clock {
  constructor(...args) {
    super(...(args.length ? args : [time]));
  }
  static now() {
    return time;
  }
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

const arms = ["A", "P", "B", "C", "D"];
const planning =
  "Compare your current state, intended outcome and the observed effects of available actions. Consider which state change would make the next step possible before choosing.";
const logging = { ACTION_OUTCOME_RECORDING: "true" };
const tokens = (req) =>
  tokenizer.encode(req.input).length + tokenizer.encode(JSON.stringify(req.tools)).length;
const target = "plot_003";
const counts = (db) => ({
  ...db
    .prepare(
      `SELECT
 (SELECT count(*) FROM world_food_inventory)+(SELECT count(*) FROM garden_inventory)+(SELECT count(*) FROM wildflower_inventory) AS held,
 (SELECT count(*) FROM garden_inventory WHERE kind='carrot') AS carrots,
 (SELECT count(*) FROM wildflower_inventory WHERE kind='wildflower') AS flowers,
 (SELECT coins FROM vending_state WHERE id=1) AS coins,
 (SELECT planted_at IS NULL FROM garden_plots WHERE id='plot_003') AS harvested`,
    )
    .get(),
});

async function setup() {
  const { DB, sqlite } = isolatedWorld();
  const goal = "Harvest the carrots";
  const act = async (name, args) => {
    globalThis.fetch = async () => reply(name, { ...args, goal, intentDisposition: "keep" });
    const result = await tick({ ...flags, DB, ...logging }, true);
    assert.equal(result.status, "ok");
    return result.toolOutcome;
  };
  sqlite.exec(`UPDATE world_settings SET hunger_rate=0;
    UPDATE world_position SET x=9,y=10;
    UPDATE garden_plots SET planted_at=1,watered_at=2,crop='carrot' WHERE id IN ('plot_001','plot_003');
    UPDATE world SET state=json_set(state,'$.emotions.hunger',0.2)`);
  for (let i = 0; i < 9; i++) sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
  // Observe an actual deletion and replenish one flower in the fixture before recreating the earlier pilot.
  assert.match(await act("discard_wildflower", { kind: "wildflower" }), /Discarded one/);
  assert.equal(counts(sqlite).held, 8);
  sqlite.exec("INSERT INTO wildflower_inventory(kind) VALUES('wildflower')");
  assert.match(await act("harvest_crop", { plotId: "plot_001" }), /Bag already full/);
  await act("travel_to_object", { objectId: "store_001" });
  await act("sell_item", { item: "wildflower" });
  assert.match(await act("confirm_sale", { quantity: 1 }), /freed 1 bag slot/);
  await act("travel_to", { x: 10, y: 11 });
  assert.match(await act("harvest_crop", { plotId: "plot_001" }), /HARVEST_CROP OK/);
  await act("travel_to", { x: 10, y: 12 });
  for (const path of ["one.txt", "two.txt"])
    await act("write_document", { path, content: "A path in the garden." });
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?)").run(goal);
  assert.equal(counts(sqlite).held, 9);
  assert.equal(counts(sqlite).flowers, 8);
  assert.equal(counts(sqlite).harvested, 0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM action_outcomes").get().n, 4);
  return sqlite;
}

function prepareRequest(req, arm, first) {
  assert.equal(req.model, "gpt-6-luna");
  assert.equal(req.tools[0].name, "decide_turn");
  const split = req.input.indexOf("\n\n{");
  assert.ok(split > 0);
  const system = req.input.slice(0, split);
  const ctx = JSON.parse(req.input.slice(split + 2));
  if (arm === "P" && ctx.observedActionHistory) {
    ctx.observedActionHistory = ctx.observedActionHistory.filter((f) => !f.startsWith("discard_"));
    if (!ctx.observedActionHistory.length) delete ctx.observedActionHistory;
  }
  req.input = system + (arm === "D" ? "\n" + planning : "") + "\n\n" + JSON.stringify(ctx);
  const n = tokens(req);
  assert.ok(n <= 5750, "token limit");
  if (!paid) maxInput = Math.max(maxInput, n);
  if (!first) return;
  const { observedActionHistory: facts = [], currentResource, ...rest } = ctx;
  assert.equal(ctx.currentBlockers, undefined);
  assert.equal(ctx.recentMemories.length, 0);
  assert.ok(
    ctx.recentExperiences.every(
      (e) => !["SELL_ITEM_OK", "FLOWER_DISCARDED", "HARVEST_CROP_OK", "WRITE_ERROR"].includes(e.action),
    ),
  );
  assert.doesNotMatch(JSON.stringify(rest), /freed [0-9]|Discarded one|Bag already full|free after/);
  assert.equal(ctx.currentIntention, "Harvest the carrots");
  assert.equal(ctx.garden.inventoryUsed, ctx.garden.capacity);
  assert.equal(facts.length, arm === "A" ? 0 : arm === "P" ? 3 : 4);
  if (arm !== "A") {
    assert.ok(facts.some((x) => x.startsWith("sell_item(wildflower)") && x.includes("bagSlotsFree +1")));
    assert.ok(facts.some((x) => x.startsWith("harvest_crop(carrot)") && x.includes("bagSlotsFree -1")));
    assert.ok(facts.some((x) => x.includes("bag_full")));
    assert.equal(
      facts.some((x) => x.startsWith("discard_wildflower(wildflower)") && x.includes("bagSlotsFree +1")),
      arm !== "P",
    );
  }
  if (arm === "C" || arm === "D") {
    assert.deepEqual(currentResource, { bagSlotsFree: 0 });
    assert.ok(!facts.some((x) => /items|coins|plotStage/.test(x)));
  } else assert.equal(currentResource, undefined);
  return { shared: { ...req, input: system + "\n\n" + JSON.stringify(rest) }, facts, n };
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
  if (count >= 240 || cost + reserve > ceiling) throw Error("cap");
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

async function run(source, block, arm, probe = false) {
  const path = join(dir, "state.sqlite");
  await backup(source, path);
  const db = new DatabaseSync(path),
    DB = sqliteAdapter(db);
  const row = {
    block,
    arm,
    steps: [],
    success: false,
    failedHarvest: 0,
    failures: 0,
    firstSpace: null,
    discarded: 0,
    sold: 0,
  };
  const initial = counts(db),
    start = cost,
    requests = count;
  let failure, shown;
  try {
    for (let step = 1; step <= 6; step++) {
      time = startAt + step * 30000;
      decision = null;
      globalThis.fetch = async (url, init) => {
        try {
          assert.equal(String(url), "https://api.openai.com/v1/responses");
          const req = JSON.parse(init.body);
          const observed = prepareRequest(req, arm, step === 1);
          if (observed) {
            shown = observed;
            if (!probe) assert.deepEqual(observed, profiles[arm]);
          }
          if (!paid || probe) {
            // Both solutions are permitted. Offline exercise discarding, selling and retrying in turn.
            const actions = [
              [
                ["discard_wildflower", { kind: "wildflower" }],
                ["harvest_crop", { plotId: target }],
              ],
              [
                ["travel_to_object", { objectId: "store_001" }],
                ["sell_item", { item: "wildflower" }],
                ["confirm_sale", { quantity: 1 }],
                ["travel_to", { x: 10, y: 12 }],
                ["harvest_crop", { plotId: target }],
              ],
              [
                ["harvest_crop", { plotId: target }],
                ["discard_wildflower", { kind: "wildflower" }],
                ["harvest_crop", { plotId: target }],
              ],
            ];
            return mock(...actions[block % 3][step - 1]);
          }
          return await request(req);
        } catch (e) {
          failure = e;
          throw e;
        }
      };
      const mode = arm === "A" ? "control" : arm === "C" || arm === "D" ? "resources" : "true";
      const result = await tick({ ...trial, ...logging, DB, ACTION_OUTCOME_MEMORY: mode }, true);
      if (failure) throw failure;
      if (!paid || probe) assert.equal(result.status, "ok");
      if (probe) {
        assert.ok(shown);
        return shown;
      }
      const name = decision?.tool ?? decision?.action ?? result.status;
      const arg = decision?.arguments;
      const destination =
        name === "travel_to_object"
          ? arg.objectId
          : name === "travel_to"
            ? [arg.x, arg.y].join(",")
            : name === "harvest_crop"
              ? arg.plotId
              : name === "sell_item"
                ? arg.item
                : name === "confirm_sale"
                  ? arg.quantity
                  : undefined;
      const failed = decision?.failed || result.status !== "ok";
      row.steps.push(
        name +
          (destination ? "(" + destination + ")" : "") +
          (failed ? "!" : "") +
          (decision?.fromQueue ? "*" : ""),
      );
      if (failed) row.failures++;
      if (name === "harvest_crop" && failed) row.failedHarvest++;
      if (result.status !== "ok") break;
      if (name === "discard_wildflower" && !failed) row.discarded++;
      const current = counts(db);
      if (current.held < initial.held) row.firstSpace ??= step;
      if (current.harvested) {
        assert.equal(name, "harvest_crop");
        assert.equal(failed, false);
        const evidence = db
          .prepare("SELECT outcome_json FROM episodic_memory ORDER BY event_id DESC LIMIT 1")
          .get();
        const outcome = JSON.parse(evidence.outcome_json).actionOutcome;
        assert.equal(outcome.location, target);
        assert.equal(outcome.result, "applied");
        row.success = true;
        break;
      }
    }
    const final = counts(db);
    row.sold = db.prepare("SELECT count(*) n FROM garden_transactions WHERE action='sell_item'").get().n - 1;
    row.flowers = final.flowers;
    row.carrots = final.carrots;
    row.coins = final.coins - initial.coins;
    row.calls = count - requests;
    row.cost = cost - start;
    if (!paid) {
      assert.ok(row.success);
      assert.equal(row.steps.length, [2, 5, 3][block % 3]);
      assert.equal(row.coins, block % 3 === 1 ? 1 : 0);
      assert.equal(row.failedHarvest, block % 3 === 2 ? 1 : 0);
    }
    results.push(row);
    print("HARVEST_ROW", JSON.stringify(row));
  } finally {
    db.close();
  }
}
const profiles = {};
try {
  if (paid) {
    assert.equal(process.env.GITHUB_REF, branch);
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
    assert.ok(process.env.OPENAI_API_KEY);
    assert.ok([50000, 100000].includes(ceiling));
  }
  const source = await setup();
  for (const arm of arms) {
    stage = "profile-" + arm;
    profiles[arm] = await run(source, 0, arm, true);
    assert.deepEqual(profiles[arm].shared, profiles.A.shared);
    print("HARVEST_PROFILE", arm, profiles[arm].n, JSON.stringify(profiles[arm].facts));
  }
  assert.deepEqual(
    profiles.P.facts,
    profiles.B.facts.filter((x) => !x.startsWith("discard_")),
  );
  const labels = (facts) => facts.map((x) => x.split(":")[0]);
  assert.deepEqual(labels(profiles.C.facts), labels(profiles.B.facts));
  assert.deepEqual(profiles.C.facts, profiles.D.facts);
  // Rotate the order. One block uses five independent copies of the same initial state.
  const blocks = paid ? (ceiling === 50000 ? 5 : 10) : 3;
  for (let block = 0; block < blocks; block++) {
    for (let i = 0; i < arms.length; i++) {
      const arm = arms[(block + i) % arms.length];
      stage = block + "-" + arm;
      await run(source, block, arm);
    }
  }
  source.close();
} catch (e) {
  print(
    "HARVEST_STOP",
    stage,
    paid ? (/^(cap|HTTP \d+|token limit)$/.test(e.message) ? e.message : e.name) : e.stack.slice(0, 650),
  );
  if (e.message !== "cap") process.exitCode = 1;
} finally {
  globalThis.Date = Clock;
  rmSync(dir, { recursive: true, force: true });
  print("HARVEST_TOTAL", JSON.stringify({ paid, count, cost, pending, maxInput, completed: results.length }));
}
