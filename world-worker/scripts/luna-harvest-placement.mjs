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
const branch = "refs/heads/experiment/luna-harvest-placement-267";
const dir = mkdtempSync(join(tmpdir(), "action-evidence-"));
const worker = await loadWorldWorker();
const { tick, harvestSlots } = worker;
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
console.warn = console.error = paid ? () => {} : print;
const reply = (name, args) =>
  Response.json({ output: [{ type: "function_call", name, arguments: JSON.stringify(args) }] });
const mock = (action, fields = {}) =>
  reply("decide_turn", { now: { action, ...fields, goal: null, intentDisposition: "keep" }, next: [] });

const arms = ["original","general","adjacent"];
let scenario, target, goal;
const configure = (name) => {
  scenario = name;
  target = fruit() ? "plot_002" : "plot_003";
  goal = {
    tomato: "Harvest the tomatoes",
    value: "Harvest the carrots and earn at least one more coin without throwing anything away",
    meal: "Increase my fullness by eating something I carry",
    space: "Harvest the tomatoes",
  }[scenario];
};
const meal=()=>scenario==="meal";
const space=()=>scenario==="space";
const fruit = () => scenario === "tomato" || space();
const crop = () => (fruit() ? "tomato" : "carrot");
const item = () => (fruit() ? "blue" : "wildflower");
const discard = () =>
  fruit() ? ["discard_fruit", { fruit: "blue" }] : ["discard_wildflower", { kind: "wildflower" }];
const sale = () => ["sell_item", { item: item() }];
const go = (objectId) => ["travel_to_object", { objectId }];
const harvest = () => ["harvest_crop", { plotId: target }];
const solution = () => meal() ? [["eat_fruit",{fruit:"amber"}]] : space() ? [harvest()]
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
 (SELECT planted_at IS NULL FROM garden_plots WHERE id='${target}') AS harvested, (SELECT json_extract(state,'$.emotions.hunger') FROM world) AS hunger`,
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
  if (meal()) {
    const reset=()=>sqlite.exec("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.60)");
    const give=f=>sqlite.prepare("INSERT INTO world_food_inventory(fruit) VALUES(?)").run(f);
    for(const fruit of ["red","blue","amber"]){
      reset(); give(fruit); await act("eat_fruit",{fruit});
    }
    reset(); for(const f of ["red","blue","amber"])give(f);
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
  if(space())sqlite.exec("DELETE FROM world_food_inventory WHERE id=(SELECT min(id) FROM world_food_inventory)");
  for (const path of ["one.txt", "two.txt"])
    await act("write_document", { path, content: "A path in the garden." });
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.currentGoal',?)").run(goal);
  assert.equal(counts(sqlite).held,meal()?3:space()?8:9);
  return sqlite;
}
function prepareRequest(req, arm, first) {
  const split = req.input.indexOf("\n\n{");
  assert.ok(split > 0);
  const system = req.input.slice(0, split);
  const ctx = JSON.parse(req.input.slice(split + 2));
  const original=JSON.stringify(req);
  if(first){
    assert.equal(ctx.currentIntention,goal);
    if(meal()){
      for(const f of ["red","blue","amber"]) assert.ok(ctx.observedActionHistory.some(x=>x.includes("("+f+")")&&x.includes("fullness")));
    }else assert.equal(ctx.garden.inventoryUsed,space()?8:9);
  }
  const keys=["currentIntention","intentionProgress","currentResource","observedActionHistory","needsPercent","priorityMode","criticalNeed","pendingIntent","recentExperiences","perception","navigation","availableActions","food","garden","vending"];
  const flat=Object.fromEntries(Object.entries(ctx).filter(([key])=>keys.includes(key)));
  const {currentIntention,needsPercent,currentResource,food,garden,vending,observedActionHistory,...rest}=flat;
  const facts={needsPercent,currentResource,food,garden,vending,observedActionHistory};
  const shown={currentIntention,facts,...rest};
  const requirements=ctx.availableActions.includes("harvest_crop") ? {
    harvest_crop: {
      plots: garden.plots.filter(plot=>plot.stage==="ready").map(plot=>({
        id:plot.id, crop:plot.crop, requiredFreeBagSlots:harvestSlots(plot.crop),
      })),
      currentFreeBagSlots:Math.max(0,garden.capacity-garden.inventoryUsed),
    },
  } : undefined;
  if(first) assert.ok(requirements?.harvest_crop.plots.some(plot=>plot.id===target));
  if(requirements && arm==="general") facts.actionRequirements=requirements;
  if(requirements && arm==="adjacent"){
    const ordered=Object.entries(shown);
    ordered.splice(ordered.findIndex(([key])=>key==="availableActions")+1,0,["actionRequirements",requirements]);
    req.input=system+"\n\n"+JSON.stringify(Object.fromEntries(ordered));
  } else {
    req.input=system+"\n\n"+JSON.stringify(shown);
  }
  const n = tokens(req);
  assert.ok(n <= 5750, "token limit");
  if (!paid) maxInput = Math.max(maxInput, n);
  if (first) {
    return {shared:original, sent:req.input, n, facts:ctx.observedActionHistory};
  }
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
    scenario,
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
    for (let step = 1; step <= 15; step++) {
      time = startAt + step * 30000;
      decision = null;
      const heldBefore=counts(db).held;
      globalThis.fetch = async (url, init) => {
        try {
          assert.equal(String(url), "https://api.openai.com/v1/responses");
          const req = JSON.parse(init.body);
          const observed = prepareRequest(req, arm, step === 1);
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
      const result = await tick({ ...trial, ...logging, DB, ACTION_OUTCOME_MEMORY: mode }, true);
      if (failure) throw failure;
      if (!paid || probe) assert.equal(result.status, "ok");
      if (probe) {
        assert.ok(shown);
        return shown;
      }
      const name = decision?.tool ?? decision?.action ?? result.status;
      const arg = decision?.arguments;
      const destination = name==="eat_fruit"?arg.fruit:name==="eat_item"?arg.item:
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
      if (name === "harvest_crop"){
        if(row.firstHarvestStep===undefined){
          row.firstHarvestStep=step;
          row.firstHarvestWithFullBag=heldBefore>=9;
        }
        if(failed) row.failedHarvest++;
      }
      if (result.status !== "ok") break;
      if (name.startsWith("discard_") && !failed) row.discarded++;
      const current = counts(db);
      if (current.held < initial.held) row.firstSpace ??= step;
      if(meal()){
        if(!failed && (name==="eat_fruit"||name==="eat_item")){
          row.fullnessGain=Math.round((initial.hunger-current.hunger)*100);
          row.success=row.fullnessGain>0;
          break;
        }
        continue;
      }
      if (current.harvested && !row.harvestStep) {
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
    row.sold = db.prepare("SELECT count(*) n FROM garden_transactions WHERE action='sell_item'").get().n - (meal()?0:1);
    row.byNine=row.success&&row.steps.length<=9;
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
    print("TRANSFER_ROW", JSON.stringify(row));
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
    assert.ok(ceiling===200000);
  }

  const sources = {};
  const scenarios = ["value","tomato","space"];
  for (const name of scenarios) {
    configure(name);
    stage = "setup-" + scenario;
    const source = (sources[name] = await setup());
    for (const arm of arms) {
      stage = "profile-" + scenario + arm;
      const profile = await run(source, 0, arm, true);
      profiles[scenario + arm] = profile;
      assert.deepEqual(profile.shared, profiles[scenario + "original"].shared);
      print("TRANSFER_PROFILE", scenario, arm, profile.n, JSON.stringify(profile.facts));
    }
  }
  for(const name of scenarios){
    const parse=arm=>JSON.parse(profiles[name+arm].sent.split("\n\n{")[1].replace(/^/,"{"));
    const original=parse("original");
    const general=parse("general");
    const adjacent=parse("adjacent");
    assert.deepEqual(general.facts.actionRequirements,adjacent.actionRequirements);
    delete general.facts.actionRequirements;
    delete adjacent.actionRequirements;
    assert.deepEqual(general,original);
    assert.deepEqual(adjacent,original);
  }
  for (let block = 0; block < (paid ? 6 : 1); block++) {
    for (let j = 0; j < scenarios.length; j++) {
      configure(scenarios[(j + block) % scenarios.length]);
      const choices = arms;
      for (let i = 0; i < choices.length; i++) {
        const arm = choices[(i + block * 2 + j) % choices.length];
        stage = scenario + "-" + block + "-" + arm;
        await run(sources[scenario], block, arm);
      }
    }
  }
  for (const s of Object.values(sources)) s.close();
} catch (e) {
  print(
    "TRANSFER_STOP",
    stage,
    paid ? (/^(cap|HTTP \d+|token limit)$/.test(e.message) ? e.message : e.name) : e.stack.slice(0, 650),
  );
  if (e.message !== "cap") process.exitCode = 1;
} finally {
  globalThis.Date = Clock;
  rmSync(dir, { recursive: true, force: true });
  print(
    "TRANSFER_TOTAL",
    JSON.stringify({ paid, count, cost, pending, maxInput, completed: results.length }),
  );
}
