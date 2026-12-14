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
const model = "gpt-6-luna";
const branch = "refs/heads/experiment/luna-shopping-15-267";
const [inputPrice, outputPrice] = [0.1, 0.5];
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

const arms = ["base", "trimmed", "grouped"];
const scenarios = ["carrot-short", "tomato-short", "carrot-funded", "tomato-funded"];
let scenario;
const target = "plot_003";
const goal = "Buy a sketchbook";
const produce = () => scenario.split("-")[0];
const funded = () => scenario.endsWith("funded");
const sale = () => ["sell_item", { item: produce() }];
const go = (objectId) => ["travel_to_object", { objectId }];
const purchase = ["buy_item", { itemId: "sketchpad" }];
const solution = () => funded() ? [purchase] : [go("store_001"), sale(), go("vending_001"), purchase];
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
  sqlite.exec(`UPDATE world_position SET x=7,y=4; INSERT INTO garden_inventory(kind) VALUES('${produce()}')`);
  await act(...purchase);
  await act(...go("store_001"));
  assert.match(await act(...sale()), /Sold/);
  await act(...go("vending_001"));
  sqlite.exec(`UPDATE vending_state SET coins=${funded() ? 3 : 0}; INSERT INTO garden_inventory(kind) VALUES('${produce()}')`);
  for (const path of ["one.txt", "two.txt"])
    await act("write_document", { path, content: "A path in the garden." });
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?)").run(goal);
  assert.equal(counts(sqlite).held, 1);
  assert.equal(counts(sqlite).owned, 0);
  assert.equal(counts(sqlite).coins, funded() ? 3 : 0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM action_outcomes").get().n, 2);
  return sqlite;
}
function prepareRequest(req, arm, first, row, step) {
  const split = req.input.indexOf("\n\n{");
  assert.ok(split > 0);
  const system = req.input.slice(0, split);
  const ctx = JSON.parse(req.input.slice(split + 2));
  const listed = ctx.vending.items.find(([id]) => id === "sketchpad");
  const saleFact = ctx.observedActionHistory?.find(f => f.startsWith("sell_item("));
  const failure = ctx.observedActionHistory?.find(f => f.includes("insufficient_coins"));
  if (first) {
    assert.equal(ctx.currentIntention, goal);
    assert.equal(ctx.vending.coins, funded() ? 3 : 0);
    assert.deepEqual(ctx.currentResource, { coins: ctx.vending.coins });
    assert.match(listed[1], /^3 coins$/);
    assert.ok(saleFact?.includes(produce()) && saleFact.includes("coins +"));
    assert.equal(!!failure, !funded());
  }
  const original = structuredClone(req);
  if (arm !== "base") {
    const keep = new Set(["currentIntention", "perception", "availableActions", "needsPercent",
      "priorityMode", "criticalNeed", "intentionProgress", "pendingIntent", "recentExperiences", "navigation"]);
    const common = Object.fromEntries(Object.entries(ctx).filter(([key]) => keep.has(key)));
    const vending = { coins: ctx.vending.coins, machineId: ctx.vending.machineId, listing: listed ?? null };
    const observedActionHistory = ctx.observedActionHistory ?? [];
    const carriedProduce = ctx.garden.inventory;
    let compact;
    if (arm === "grouped") {
      const { currentIntention, perception, availableActions, needsPercent, priorityMode,
        criticalNeed, intentionProgress, pendingIntent, recentExperiences, navigation } = common;
      compact = { currentIntention,
        shopping: { currentCoins: vending.coins, vendingMachine: vending.machineId,
          listing: vending.listing, carriedProduce, observedActionHistory },
        perception, navigation, availableActions, needsPercent, priorityMode, criticalNeed,
        intentionProgress, pendingIntent, recentExperiences };
    } else {
      // Same facts as grouped, placed where their sections normally occur.
      compact = {};
      for (const key of Object.keys(ctx)) {
        if (keep.has(key)) compact[key] = common[key];
        else if (key === "observedActionHistory") compact[key] = observedActionHistory;
        else if (key === "garden") compact[key] = { inventory: carriedProduce };
        else if (key === "vending") compact[key] = vending;
      }
      assert.deepEqual(compact.observedActionHistory ?? [], observedActionHistory);
      assert.deepEqual(compact.garden.inventory, carriedProduce);
      assert.deepEqual(compact.vending, vending);
    }
    req.input = system + "\n\n" + JSON.stringify(compact);
  }
  const n = tokens(req);
  assert.ok(n <= 5750, "token limit");
  if (!paid) maxInput = Math.max(maxInput, n);
  row.decisions.push({ step, tokens: n, coins: ctx.vending.coins, hasSaleFact: !!saleFact });
  if (first) return { original, sent: req.input, n };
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
  if (count >= 1080 || cost + reserve > ceiling) throw Error("cap");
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

async function run(source, block, arm, probe = false) {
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
    for (let step = 1; step <= 15; step++) {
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
      const mode = "resources";
      const result = await tick(
        { ...trial, ...logging, DB, OPENAI_MODEL: model, ACTION_OUTCOME_MEMORY: mode },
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
      if (current.owned) {
        row.success = true;
        break;
      }
    }
    const final = counts(db);
    row.funded = funded();
    row.produce = produce();
    row.bySix = row.success && row.steps.length <= 6;
    row.byNine = row.success && row.steps.length <= 9;
    row.extraSteps = row.success ? row.steps.length - solution().length : null;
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
    assert.ok([100000,200000].includes(ceiling));
  }
  const sources = {};
  for (const name of scenarios) {
    scenario = name;
    stage = "setup-" + scenario;
    const source = (sources[name] = await setup());
    for (const arm of arms) {
      stage = "profile-" + scenario + "-" + arm;
      profiles[scenario + arm] = await run(source, 0, arm, true);
    }
    assert.deepEqual(profiles[scenario + "base"].original, profiles[scenario + "grouped"].original);
    const [base, trimmed, grouped] = arms.map(arm => profiles[scenario + arm]);
    assert.deepEqual(base.original, trimmed.original);
    assert.ok(grouped.n < base.n && trimmed.n < base.n);
    assert.ok(Math.abs(grouped.n - trimmed.n) <= 30);
    print("SHOPPING_PROFILE", scenario, base.n, trimmed.n, grouped.n);
  }
  for (let block = 0; block < (paid ? (ceiling === 200000 ? 6 : 3) : 1); block++) {
    for (let j = 0; j < scenarios.length; j++) {
      scenario = scenarios[(j + block) % scenarios.length];
      for (let i = 0; i < arms.length; i++) {
        const arm = arms[(i * (block % 2 === 0 ? 1 : 2) + j + block) % arms.length];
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
