// Isolated experiment only. The Worker still validates and stores the thought.
import assert from "node:assert/strict";

const variant = properties => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false
});
const literal = value => ({type: "string", enum: [value]});
const text = maxLength => ({type: "string", maxLength});

export function offerReflection(request, projects) {
  const think = request.tools.find(tool => tool.name === "think");
  if (!think) return;
  const options = [{type: "null"}, variant({kind: literal("aim"), goal: text(180)})];
  if (projects.length < 3) {
    options.push(variant({kind: literal("save"), title: text(100), goal: text(180)}));
  }
  if (projects.length) {
    options.push(variant({kind: literal("resume"), id: {type: "integer", enum: projects.map(p => p.id)}}));
  }
  think.parameters.properties.commitment = {anyOf: options};
  think.parameters.required.push("commitment");
  think.parameters.properties.nextStep.description = "Concrete next step, required to save a project. Otherwise optional.";
  think.description = "Reflect on experience. Leave commitment null, choose an aim, save an aim worth returning to, or resume an open project. Explain why in assessment.";
}

export function extractReflection(body) {
  const calls = body.output?.filter(item => item.type === "function_call") ?? [];
  if (calls.length !== 1 || calls[0].name !== "think") return null;
  const {commitment, ...thought} = JSON.parse(calls[0].arguments);
  calls[0].arguments = JSON.stringify(thought);
  return {commitment, thought};
}

export async function applyReflection(choice, world, projects, worker, DB, sqlite) {
  const {commitment, thought} = choice;
  if (commitment === null) return;
  const {kind, id, title} = commitment;
  assert.ok(["aim", "save", "resume"].includes(kind));
  const prior = projects.find(p => p.id === id);
  const goal = kind === "resume" ? prior?.objective : commitment.goal;
  assert.ok(typeof goal === "string" && goal.trim() && goal.length <= 180);
  const before = world.currentGoal;
  if (before !== goal.trim()) {
    const update = worker.validateIntention({
      operation: before ? "revise" : "set", goal,
      reason: thought.assessment.trim().slice(0,180),
      evidenceEventIds: thought.evidenceEventIds
    }, before, new Set(thought.evidenceEventIds)); // Already checked against offered evidence by THINK.
    world.intentionProgress = worker.recordProgress(world.intentionProgress, before,
      update.goal, world.tickCount, null, update);
    world.currentGoal = update.goal;
  }
  sqlite.exec("SAVEPOINT reflection");
  try {
    if (kind === "save") {
      assert.ok(title?.trim() && title.length <= 100 && thought.nextStep?.trim());
      await worker.createProject(DB, title, goal.trim(), thought.nextStep);
    }
    if (kind === "resume" && prior.status === "paused") {
      await worker.updateProject(DB, id, prior.next_step, prior.progress_note, "active");
    }
    sqlite.prepare("UPDATE world SET state=? WHERE id=1").run(JSON.stringify(world));
    sqlite.exec("RELEASE reflection");
  } catch (error) {
    sqlite.exec("ROLLBACK TO reflection");
    sqlite.exec("RELEASE reflection");
    throw error;
  }
}
