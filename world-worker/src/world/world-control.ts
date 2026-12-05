import { scheduledAsleep } from "../sleep-schedule";
import { journeyRow, pauseJourney, resumeJourney } from "../journeys";

// Control lives outside the AI-editable personality state.
export async function manualAutonomousEnabled(db: D1Database): Promise<boolean> {
  const row = await db.prepare("SELECT autonomous_enabled FROM world_control WHERE id=1")
    .first<{ autonomous_enabled: number }>();
  if (!row) throw new Error("World control missing. Run the sleep-toggle migration.");
  return row.autonomous_enabled === 1;
}
export async function autonomousEnabled(db: D1Database): Promise<boolean> {
  return !scheduledAsleep(new Date()) && await manualAutonomousEnabled(db);
}
// Manual sleep is an independent owner override. The 22:00–06:00 UK schedule
// pauses journeys without changing the stored owner setting.
export async function syncScheduledRest(db:D1Database,now:Date) {
  const ownerEnabled=await manualAutonomousEnabled(db);
  const rest=scheduledAsleep(now);
  const journey=await journeyRow(db);
  if((rest || !ownerEnabled) && journey.status==="travelling")await pauseJourney(db,now);
  else if(!rest && ownerEnabled && journey.status==="paused")await resumeJourney(db,now);
}
