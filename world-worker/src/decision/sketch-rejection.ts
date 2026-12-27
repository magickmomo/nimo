import type {EventRow} from "../journal/events";
import {DecisionFailure} from "./decision-failure";

// Allowlist validator-owned messages only. Never pass rejected marks, returned
// tool arguments, or private drafts through to logs or the next model turn.
const feedback = new Map([
  ["Invalid sketch ID","Use the active sketch ID."],
  ["Draw 1–8 strokes per action","Send 1–8 marks per action."],
  ["Invalid stroke","Send each mark as an object."],
  ["Choose pencil, brush or eraser","Choose pencil, brush or eraser."],
  ["Choose line, curve, polygon or ellipse","Choose line, curve, polygon or ellipse."],
  ["A polygon needs 3–24 vertices","A polygon needs 3–24 vertices."],
  ["An ellipse needs two bounding corners","An ellipse needs two opposite bounding corners."],
  ["Ellipse corners must span both axes","Ellipse corners must span both axes."],
  ["Use line or curve for erasing","Use line or curve for erasing."],
  ["Opacity must be 0–1","Use opacity 0–1 or null."],
  ["Eraser width must be 1–32","Use eraser width 1–32."],
  ["A curve needs [start, control, end]","A curve needs exactly three points."],
  ["Each stroke needs 2–24 points","A line needs 2–24 points."],
  ["Invalid stroke coordinates","Use integer [x,y] pairs within the canvas."],
  ["Y coordinate outside canvas","Use y coordinates from 0 to 180."],
  ["Colour must be #RRGGBB","Use a #RRGGBB colour."],
  ["Brush width must be 1–16","Use brush width 1–16."],
  ["Pencil width must be 1–8","Use pencil width 1–8."],
]);
const prefix="Drawing rejected; no marks saved. ";
const messages=new Set([...feedback.values()].map(text=>prefix+text));

export function sketchDecisionFailure(name:unknown,error:unknown):DecisionFailure|null {
  if(name!=="draw_strokes"||!(error instanceof Error))return null;
  const text=feedback.get(error.message);
  return text?new DecisionFailure("sketch_input_invalid",prefix+text):null;
}

export function safeSketchRejectionMessage(error:unknown):string|null {
  return error instanceof DecisionFailure&&error.code==="sketch_input_invalid"&&messages.has(error.message)
    ? error.message : null;
}

// Keep only the newest actionable rejection since the last real turn.
// Keep this tool feedback out of the recent world-event slots.
export function sketchRejectionContext(history:readonly EventRow[]):string|null {
  for(const event of history){
    if(event.kind!=="system")break;
    if(event.action!=="ERROR")continue;
    const text=event.content.slice("Decision failed: ".length);
    if(event.content.startsWith("Decision failed: ")&&messages.has(text))return text;
    if(event.content==="Decision failed: Model decision failed (private draft option was offered)")
      return "Previous decision rejected; no action ran. Check the tool arguments.";
  }
  return null;
}
