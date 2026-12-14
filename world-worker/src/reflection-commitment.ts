import {DecisionFailure} from "./decision/decision-failure";
import {validateIntention} from "./intention-progress";
import type {Project} from "./projects";
import type {StructuredThought} from "./structured-thinking";

export type ReflectionProject = {kind:"save";title:string;objective:string;nextStep:string} |
  {kind:"resume";id:number};
export type ReflectionCommitment = {goal:string;project?:ReflectionProject};

const open = (projects:readonly Project[]) => projects.filter(p=>p.status==="active"||p.status==="paused");
const literal = (value:string) => ({type:"string",enum:[value]});
const option = (properties:Record<string,unknown>) => ({
  type:"object",properties,required:Object.keys(properties),additionalProperties:false,
});

export function reflectionFields(projects:readonly Project[],catalogue=false) {
  const available = open(projects);
  const goal = {type:"string",minLength:1,maxLength:180};
  return {description:"Optional commitment. Use none to reflect without changing your work.",
    anyOf:[
      option({kind:literal("none")}),
      option({kind:literal("aim"),goal}),
      ...(catalogue||available.length<3 ? [option({kind:literal("save"),goal,title:{type:"string",minLength:1,maxLength:100}})] : []),
      ...(catalogue||available.length ? [option({kind:literal("resume"),id:catalogue?{type:"integer"}:{type:"integer",enum:available.map(p=>p.id)}})] : []),
    ],
  };
}

export function resolveReflection(raw:unknown, thought:StructuredThought, projects:readonly Project[]):ReflectionCommitment|null {
  const invalid = ():never => { throw new DecisionFailure("reflection_commitment_invalid","Invalid THINK commitment"); };
  if (!raw || typeof raw!=="object" || Array.isArray(raw)) return invalid();
  const choice = raw as Record<string,unknown>;
  const available = open(projects);
  if (choice.kind==="none"&&Object.keys(choice).length===1) return null;
  if (choice.kind==="resume"&&Object.keys(choice).length===2) {
    const project = available.find(p=>p.id===choice.id);
    if (!project) return invalid();
    return {goal:project.objective.length<=180 ? project.objective : project.title,project:{kind:"resume",id:project.id}};
  }
  const goal = typeof choice.goal==="string" ? choice.goal.trim() : "";
  if (!goal || goal.length>180) return invalid();
  if (choice.kind==="aim"&&Object.keys(choice).length===2) return {goal};
  if (choice.kind==="save"&&Object.keys(choice).length===3&&available.length<3&&thought.nextStep) {
    const title = typeof choice.title==="string" ? choice.title.trim() : "";
    if (title&&title.length<=100) return {goal,project:{kind:"save",title,objective:goal,nextStep:thought.nextStep}};
  }
  return invalid();
}

export function reflectionIntention(commitment:ReflectionCommitment, thought:StructuredThought, before:string|null) {
  if (commitment.goal===before) return undefined;
  return validateIntention({
    operation:before ? "revise" : "set",goal:commitment.goal,reason:thought.assessment.slice(0,180),
    evidenceEventIds:thought.evidenceEventIds,
  },before,new Set(thought.evidenceEventIds)); // THINK has already validated these against available outcomes.
}

// The guarded state write establishes the commit. D1 executes the batch as one
// transaction, so a failed project write also rolls back the goal change.
export async function persistReflection(db:D1Database, saved:string, lease:string, previousTick:number, project?:ReflectionProject) {
  const guard = "id=1 AND next_tick=? AND COALESCE(json_extract(state,'$.tickCount'),0)=?";
  const accepted = "EXISTS(SELECT 1 FROM world WHERE id=1 AND next_tick=? AND state=?)";
  if (!project) {
    const result = await db.prepare(`UPDATE world SET state=? WHERE ${guard}`).bind(saved,lease,previousTick).run();
    return result.meta.changes===1;
  }
  const commitState = JSON.stringify({...JSON.parse(saved),reflectionCommitId:crypto.randomUUID()});
  const save = project.kind==="save";
  const eligible = save
    ? "(SELECT COUNT(*) FROM nimo_projects WHERE status IN ('active','paused'))<3"
    : "EXISTS(SELECT 1 FROM nimo_projects WHERE id=? AND status IN ('active','paused'))";
  const world = db.prepare(`UPDATE world SET state=? WHERE ${guard} AND ${eligible}`)
    .bind(commitState,lease,previousTick,...(save ? [] : [project.id]));
  const change = save
    ? db.prepare(`INSERT INTO nimo_projects(title,objective,next_step) SELECT ?,?,? WHERE ${accepted}`)
      .bind(project.title,project.objective,project.nextStep,lease,commitState)
    : db.prepare(`UPDATE nimo_projects SET status='active',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE id=? AND status='paused' AND ${accepted}`).bind(project.id,lease,commitState);
  const [result] = await db.batch([world,change]);
  return result.meta.changes===1;
}
