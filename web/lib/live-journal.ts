import type {WorldEvent} from "./world";

export const DEFAULT_JOURNAL_WINDOW = "all";
const HOURS = {"1h": 1, "6h": 6, "24h": 24, all: 0} as const;
export type JournalWindow = keyof typeof HOURS;

// Both APIs return the same public event shape, with newest IDs first. Using
// the ID avoids duplicates when a live event later appears on a history page.
export function mergeJournalActivity(history:readonly WorldEvent[],live:readonly WorldEvent[]) {
  if(!live.length)return history;
  const byId=new Map(history.map(event=>[event.id,event]));
  for(const event of live)byId.set(event.id,event);
  return [...byId.values()].sort((a,b)=>b.id-a.id);
}

export function journalActivityInWindow(events:readonly WorldEvent[],range:JournalWindow,now:number) {
  const hours=HOURS[range];
  if(!hours)return events;
  const cutoff=now-hours*3600_000;
  return events.filter(event=>Date.parse(event.created_at)>=cutoff);
}

export function journalFeedMissedEvents(previous:readonly WorldEvent[],next:readonly WorldEvent[]) {
  // A full live slice may have rolled past the last event seen in a hidden
  // tab. Only then ask for a fresh paginated head to bridge the gap.
  const oldest=next.at(-1);
  return next.length>=24 && !!previous[0] && !!oldest && oldest.id>previous[0].id;
}
