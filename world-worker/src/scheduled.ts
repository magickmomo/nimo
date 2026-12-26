import {documentsEnabled} from "./workspace/document-policy";
import {runLiveAffect} from "./affect/live";
import { consolidatePersonalExperiences, reviewDurableMemories } from "./memory";
import { BudgetBlocked } from "./api-budget";
import { saveWorldSnapshot } from "./world-snapshot-cache";
import { researchOracleQuestion } from "./oracle";
import { archiveLatestCompletedDay, shouldArchiveNow } from "./daily-archive";
import { publicWorldSnapshot } from "./world/public-snapshot";
import { autonomousEnabled, syncScheduledRest } from "./world/world-control";
import type { Env } from "./bindings";
import { log } from "./journal/write-event";
import { tick, QUEUED_STEP_INTERVAL_MS } from "./turn/tick";

export async function scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
  // Cloudflare cron is minute-granular. Within each invocation poll active
  // journeys at shorter intervals; make LLM decisions only when idle and due.
  // The UK sleep clock is independent of owner pause and of daily archiving.
  ctx.waitUntil((async () => {
    await syncScheduledRest(env.DB,new Date());
    const began = Date.now();
    let nextCheck = began;
    while (Date.now() - began < 55000) {
      const delay = nextCheck - Date.now();
      if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve,delay));
      if (Date.now() - began >= 55000 || !(await autonomousEnabled(env.DB))) break;
      let interval = 10000;
      try {
        const result = await tick(env);
        if (result.status === "sleeping" || result.status === "budget_wait" || result.status === "resting") break;
        if ("queuedNext" in result && result.queuedNext) interval = QUEUED_STEP_INTERVAL_MS;
        else if (result.status === "action_in_progress") interval = 2000;
      } catch (e) {
        await log(env.DB, "system", `Tick error: ${String(e).slice(0, 180)}`, "ERROR");
      }
      nextCheck = Date.now() + interval;
    }
  })());
  // Store a public, last-known world view every ten minutes independently of visitors.
  if(env.ARCHIVES && new Date().getUTCMinutes()%10===0) {
    ctx.waitUntil(publicWorldSnapshot(env.DB,undefined,env.DISCOVERY_MARKER_ENABLED==="true",env.TERMINAL_ENABLED==="true"&&!!env.WORKSHOP_WRITER,env.REST_ACTION_ENABLED!=="false",undefined,documentsEnabled(env),env.WORLD_EDITING_ENABLED==="true",env.LAND_EXPANSION_ENABLED==="true")
      .then(snapshot=>saveWorldSnapshot(env.ARCHIVES,snapshot,true))
      .catch(error=>console.error("World snapshot cache refresh failed",error)));
  }
  // Retry pending evidence when no decision occurs, including while asleep.
  if(env.MEMORY_CONSOLIDATION_ENABLED==="true" && new Date().getUTCMinutes()%5===0) {
    ctx.waitUntil(consolidatePersonalExperiences(env).catch(error=>{
      if(!(error instanceof BudgetBlocked))console.error("Personal memory consolidation unavailable",error);
    }));
  }
  // Retain supported memories from the last completed UTC day. Retry during
  // the day if the first attempt fails; the review is idempotent.
  if(env.MEMORY_CONSOLIDATION_ENABLED==="true" && new Date().getUTCMinutes()%15===0) {
    ctx.waitUntil(reviewDurableMemories(env.DB).catch(error=>console.error("Daily memory retention unavailable",error)));
  }
  if(env.AFFECT_SHADOW_ENABLED==="true") ctx.waitUntil(runLiveAffect(env).catch(error=>console.error("Shadow affect unavailable",error)));
  // Research queued questions independently of the awake decision loop.
  ctx.waitUntil(researchOracleQuestion(env).catch(error=>console.error("Oracle research failed",error)));
  // Archive even if Nimo is asleep or the owner has paused him. Write only
  // one private R2 object for the latest completed UK 22:00-to-22:00 day.
  if(env.ARCHIVES && shouldArchiveNow(new Date())) {
    ctx.waitUntil(archiveLatestCompletedDay(env.DB,env.ARCHIVES,new Date())
      .catch(err=>console.error("Daily archive failed",err)));
  }
}
