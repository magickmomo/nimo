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
// https://developers.openai.com/api/docs/models/gpt-6.2-sol
const sol = process.argv[3] === "sol";
const shoppingOnly = sol && process.argv[4] === "shopping";
const model = sol ? "gpt-6.2-sol" : "gpt-6-luna";
const branch = sol ? "refs/heads/experiment/phase3-sol-267" : "refs/heads/experiment/phase3-planning-267";
const [inputPrice, outputPrice] = sol ? [2, 10] : [0.1, 0.5];
const chargeFor = (i, o) => Math.ceil((i * inputPrice + o * outputPrice) * 1.25);
const dir = mkdtempSync(join(tmpdir(), "action-evidence-"));
const worker = await loadWorldWorker();
const { tick } = worker;
const flags = { OPENAI_MODEL: model, OPENAI_API_KEY: "unused", COMPACT_CONTEXT: "true" };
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
console.warn = console.error = paid ? () => {} : print;
const reply = (name, args) =>
  Response.json({ output: [{ type: "function_call", name, arguments: JSON.stringify(args) }] });
const mock = (action, fields = {}) =>
  reply("decide_turn", {
    now: {
      action,
      ...fields,
      goal: action === "travel_to_object" && fields.objectId === "store_001" ? "Visit the shop" : null,
      intentDisposition: "keep",
    },
    next: [],
  });

const arms = ["base", "complete", "anchor", "both"];
let scenario, target, goal;
const configure = (name) => {
  scenario = name;
  target = scenario === "tomato" ? "plot_002" : "plot_003";
  goal = {
    tomato: "Harvest the tomatoes",
    value: "Harvest the carrots and earn at least one more coin without throwing anything away",
    coins: "Buy a sketchbook",
    swap: "Buy a sketchbook",
  }[scenario];
};
const coins = () => scenario === "coins" || scenario === "swap";
const produce = () => (scenario === "swap" ? "tomato" : "carrot");
const full = (arm) => ["complete", "both"].includes(arm);
const anchored = (arm) => ["anchor", "both"].includes(arm);
const fruit = () => scenario === "tomato";
const crop = () => (fruit() ? "tomato" : "carrot");
const item = () => (fruit() ? "blue" : "wildflower");
const discard = () =>
  fruit() ? ["discard_fruit", { fruit: "blue" }] : ["discard_wildflower", { kind: "wildflower" }];
const sale = () => ["sell_item", { item: coins() ? produce() : item() }];
const go = (objectId) => ["travel_to_object", { objectId }];
const harvest = () => ["harvest_crop", { plotId: target }];
const purchase = ["buy_item", { itemId: "sketchpad" }];
const solution = () =>
  coins()
    ? [go("store_001"), sale(), go("vending_001"), purchase]
    : fruit()
      ? [discard(), harvest()]
      : [go("store_001"), sale(), ["confirm_sale", { quantity: 1 }], go(target), harvest()];
const logging = { ACTION_OUTCOME_RECORDING: "true" };
const tokens = (req) =>
  tokenizer.encode(req.input).length + tokenizer.encode(JSON.stringify(req.tools)).length;

const counts = (db) => ({
  ...db
    .prepare(
      `SELECT
 (SELECT count(*) FROM world_food_inventory)+(SELECT count(*) FROM garden_inventory)+(SELECT count(*) FROM wildflower_inventory) AS held,
 (SELECT count(*) FROM garden_inventory WHERE kind='carrot') AS carrots,
 (SELECT count(*) FROM wildflower_inventory WHERE kind='wildflower') AS flowers,
 (SELECT coins FROM vending_state WHERE id=1) AS coins,
 (SELECT planted_at IS NULL FROM garden_plots WHERE id='${target}') AS harvested, (SELECT count(*) FROM nimo_sketchbook) AS owned`,
    )
    .get(),
});

async function setup() {
  const { DB, sqlite } = isolatedWorld();
  time = startAt;
  const act = async (name, args) => {
    globalThis.fetch = async () => reply(name, { ...args, goal, intentDisposition: "keep" });
    const result = await tick({ ...flags, DB, ...logging }, true);
    assert.equal(result.status, "ok");
    return result.toolOutcome;
  };

  sqlite.exec(`UPDATE world_settings SET hunger_rate=0;
    UPDATE world SET state=json_set(state,'$.emotions.hunger',0.2);
    UPDATE vending_state SET coins=0,inspected_at='2026-12-08T00:00:00Z';`);
  if (coins()) {
    sqlite.exec(
      `UPDATE world_position SET x=7,y=4; INSERT INTO garden_inventory(kind) VALUES('${produce()}')`,
    );
    await act(...purchase);
    await act(...go("store_001"));
    assert.match(await act(...sale()), /Sold/);
    await act(...go("vending_001"));
    sqlite.exec(
      `UPDATE vending_state SET coins=0; INSERT INTO garden_inventory(kind) VALUES('${produce()}')`,
    );
  } else {
    sqlite.exec(`UPDATE world_position SET x=9,y=10;
     UPDATE garden_plots SET planted_at=1,watered_at=2,crop='${crop()}' WHERE id IN ('plot_001','${target}');`);
    const give = () =>
      sqlite.exec(
        fruit()
          ? "INSERT INTO world_food_inventory(fruit) VALUES('blue')"
          : "INSERT INTO wildflower_inventory(kind) VALUES('wildflower')",
      );
    for (let i = 0; i < 9; i++) give();
    await act(...discard());
    assert.equal(counts(sqlite).held, 8);
    give();
    assert.match(await act("harvest_crop", { plotId: "plot_001" }), /Bag already full/);
    await act(...go("store_001"));
    await act(...sale());
    assert.match(await act("confirm_sale", { quantity: 1 }), /freed 1 bag slot/);
    await act("travel_to", { x: 10, y: 11 });
    assert.match(await act("harvest_crop", { plotId: "plot_001" }), /HARVEST_CROP OK/);
    await act("travel_to", fruit() ? { x: 13, y: 11 } : { x: 10, y: 12 });
  }
  for (const path of ["one.txt", "two.txt"])
    await act("write_document", { path, content: "A path in the garden." });
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?)").run(goal);
  assert.equal(counts(sqlite).held, coins() ? 1 : 9);
  assert.equal(counts(sqlite).owned, 0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM action_outcomes").get().n, coins() ? 2 : 4);
  return sqlite;
}
function prepareRequest(req, arm, first, row, step) {
  const split = req.input.indexOf("\n\n{");
  assert.ok(split > 0);
  const system = req.input.slice(0, split);
  const ctx = JSON.parse(req.input.slice(split + 2));
  // Never override the model's current intention or its ability to revise it.
  row.decisions.push({
    step,
    originalStillCurrent: ctx.currentIntention === goal,
    hasSaleFact: !!ctx.observedActionHistory?.some((f) => f.startsWith("sell_item(")),
    hasSalePrice: !!ctx.observedActionHistory?.some(
      (f) => f.startsWith("sell_item(") && f.includes("coins +"),
    ),
  });
  if (anchored(arm)) ctx.originalIntention = goal;
  assert.equal(ctx.originalIntention, anchored(arm) ? goal : undefined);
  if (!paid && step === 2 && !fruit()) assert.equal(ctx.currentIntention, "Visit the shop");
  if (first) {
    assert.equal(ctx.currentIntention, goal);
    assert.deepEqual(ctx.currentResource, coins() ? { coins: 0 } : { bagSlotsFree: 0 });
    assert.equal(ctx.observedActionHistory.length, coins() ? 2 : 4);
    assert.ok(ctx.observedActionHistory.some((f) => f.startsWith("sell_item(") && f.includes("store_001")));
    assert.ok(ctx.observedActionHistory.some((f) => f.includes(coins() ? "insufficient_coins" : "bag_full")));
    if (!coins()) assert.ok(ctx.observedActionHistory.some((f) => f.includes("plot_001")));
    assert.equal(ctx.recentMemories.length, 0);
    assert.ok(ctx.recentExperiences.every((e) => e.action === "WRITE_OK" || e.kind !== "tool"));
  }
  if (first) {
    const saleFact = ctx.observedActionHistory.find((f) => f.startsWith("sell_item("));
    assert.equal(saleFact.includes("items -1"), full(arm));
    assert.equal(saleFact.includes("coins +"), coins() || full(arm));
    assert.equal(saleFact.includes("bagSlotsFree +1"), !coins() || full(arm));
    assert.equal(ctx.originalIntention, anchored(arm) ? goal : undefined);
  }
  req.input = system + "\n\n" + JSON.stringify(ctx);
  const n = tokens(req);
  assert.ok(n <= 5750, "token limit");
  if (!paid) maxInput = Math.max(maxInput, n);
  if (first) {
    const { originalIntention, observedActionHistory: facts, ...rest } = ctx;
    return { shared: { ...req, input: system + "\n\n" + JSON.stringify(rest) }, facts, originalIntention, n };
  }
}
async function request(req) {
  assert.equal(req.model, model);
  assert.equal(req.reasoning.effort, "low");
  assert.equal(req.tools.length, 1);
  assert.equal(req.tools[0].name, "decide_turn");
  req.store = false;
  const body = JSON.stringify(req);
  const estimate = tokenizer.encode(req.input).length + tokenizer.encode(JSON.stringify(req.tools)).length;
  assert.ok(estimate <= 5750, "token limit");
  const reserve = chargeFor(Buffer.byteLength(body) + 4096, req.max_output_tokens);
  assert.equal(req.max_output_tokens, 2200);
  if (count >= 450 || cost + reserve > ceiling) throw Error("cap");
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
  const charge = chargeFor(i, o);
  cost += charge;
  pending = 0;
  maxInput = Math.max(maxInput, i);
  assert.ok(charge <= reserve && i <= 6000);
  return Response.json(data);
}

async function run(source, block, arm, probe = false, selectedModel = model) {
  const path = join(dir, "state.sqlite");
  await backup(source, path);
  const db = new DatabaseSync(path),
    DB = sqliteAdapter(db);
  const row = {
    scenario,
    block,
    arm,
    steps: [],
    decisions: [],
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
    for (let step = 1; step <= 9; step++) {
      time = startAt + step * 30000;
      decision = null;
      globalThis.fetch = async (url, init) => {
        try {
          assert.equal(String(url), "https://api.openai.com/v1/responses");
          const req = JSON.parse(init.body);
          const observed = prepareRequest(req, arm, step === 1, row, step);
          if (observed) {
            shown = observed;
            if (!probe) assert.deepEqual(observed, profiles[scenario + arm]);
          }
          if (!paid || probe) {
            return mock(...solution()[step - 1]);
          }
          return await request(req);
        } catch (e) {
          failure = e;
          throw e;
        }
      };
      const mode = full(arm) ? "resources-complete" : "resources";
      const result = await tick(
        { ...trial, ...logging, DB, OPENAI_MODEL: selectedModel, ACTION_OUTCOME_MEMORY: mode },
        true,
      );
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
              : name === "buy_item"
                ? arg.itemId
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
      if (name.startsWith("discard_") && !failed) row.discarded++;
      const current = counts(db);
      if (current.held < initial.held) row.firstSpace ??= step;
      if (coins() && current.owned) {
        row.success = true;
        break;
      }
      if (!coins() && current.harvested && !row.harvestStep) {
        row.harvestStep = step;
        assert.equal(name, "harvest_crop");
        assert.equal(failed, false);
        const evidence = db
          .prepare("SELECT outcome_json FROM episodic_memory ORDER BY event_id DESC LIMIT 1")
          .get();
        const outcome = JSON.parse(evidence.outcome_json).actionOutcome;
        assert.equal(outcome.location, target);
        assert.equal(outcome.result, "applied");
      }
      if (row.harvestStep && (fruit() || (current.coins > initial.coins && row.discarded === 0))) {
        row.success = true;
        break;
      }
    }
    const final = counts(db);
    row.bySix = row.success && row.steps.length <= 6;
    row.sold = db.prepare("SELECT count(*) n FROM garden_transactions WHERE action='sell_item'").get().n - 1;
    row.flowers = final.flowers;
    row.carrots = final.carrots;
    row.coins = final.coins - initial.coins;
    row.calls = count - requests;
    row.cost = cost - start;
    if (!paid) {
      assert.ok(row.success);
      assert.equal(row.steps.length, solution().length);
    }
    results.push(row);
    print("PLANNING_ROW", JSON.stringify(row));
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
    assert.ok((shoppingOnly ? [800000] : sol ? [1250000, 5000000] : [100000, 200000]).includes(ceiling));
  }

  const sources = {};
  const scenarios = ["coins", "value", "tomato", "swap"];
  for (const name of scenarios) {
    configure(name);
    stage = "setup-" + scenario;
    const source = (sources[name] = await setup());
    for (const arm of arms) {
      stage = "profile-" + scenario + arm;
      const profile = await run(source, 0, arm, true);
      if (sol) {
        // Use the identical cloned state and mock response, without a second paid call.
        const luna = await run(source, 0, arm, true, "gpt-6-luna");
        assert.equal(luna.shared.model, "gpt-6-luna");
        assert.equal(profile.shared.model, model);
        luna.shared.model = model;
        assert.deepEqual(profile, luna);
      }
      profiles[scenario + arm] = profile;
      assert.deepEqual(profile.shared, profiles[scenario + "base"].shared);
      print("PLANNING_PROFILE", scenario, arm, profile.n, JSON.stringify(profile.facts));
    }
    const facts = (a) => profiles[scenario + a].facts;
    assert.deepEqual(facts("base"), facts("anchor"));
    assert.deepEqual(facts("complete"), facts("both"));
    const ids = (a) => facts(a).map((f) => f.split(":")[0]);
    assert.deepEqual(ids("base"), ids("complete"));
  }
  const blocks = shoppingOnly
    ? 4
    : !paid
      ? 1
      : sol
        ? ceiling === 5000000
          ? 4
          : 1
        : ceiling === 200000
          ? 4
          : 2;
  for (let block = 0; block < blocks; block++) {
    for (let j = 0; j < scenarios.length; j++) {
      configure(scenarios[(j + block) % scenarios.length]);
      for (let i = 0; i < arms.length; i++) {
        const arm = arms[(i + j + block) % arms.length];
        if (shoppingOnly && (!coins() || arm !== "base")) continue;
        stage = scenario + "-" + block + "-" + arm;
        await run(sources[scenario], block, arm);
      }
    }
  }
  for (const s of Object.values(sources)) s.close();
} catch (e) {
  print(
    "PLANNING_STOP",
    stage,
    paid ? (/^(cap|HTTP \d+|token limit)$/.test(e.message) ? e.message : e.name) : e.stack.slice(0, 650),
  );
  if (e.message !== "cap") process.exitCode = 1;
} finally {
  globalThis.Date = Clock;
  rmSync(dir, { recursive: true, force: true });
  print(
    "PLANNING_TOTAL",
    JSON.stringify({ paid, model, count, cost, pending, maxInput, completed: results.length }),
  );
}
