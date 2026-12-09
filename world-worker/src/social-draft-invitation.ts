import {londonHour} from "./sleep-schedule";
import {utcDay} from "./utc-day";

export const SOCIAL_DRAFT_INVITATION_HOUR=18;

// The entire 18:00–22:00 London window falls on the same UTC day even
// during BST. Use the same day key as the existing private outbox.
export function dueSocialDraftInvitation(now:Date,lastInvited?:string){
  const hour=londonHour(now);
  const day=utcDay(now);
  return hour>=SOCIAL_DRAFT_INVITATION_HOUR&&hour<22&&lastInvited!==day?day:undefined;
}

export function socialDraftGuidance(invited:boolean){
  return invited
    ? "\nEvening invitation: draft one real moment from today, with finished art if it fits. Optional and private. No visitor text, private notes or personal data."
    : "\nOptional private draft: share a thought about your world or caption a finished sketch. Never include visitor messages, personal data or private documents. Nothing gets posted.";
}
