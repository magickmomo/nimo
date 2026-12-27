import { validateStrokes, type SketchStroke } from "../sketchbook";

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
function normalizeStroke(raw: unknown) {
  const mark = record(raw);
  if (!mark) throw Error("Invalid stroke");
  let { color } = mark;
  let corrected = false;
  if (typeof color === "string" && /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color.trim())) {
    const hex = color.trim().replace(/^#/, "");
    const normalized = "#" + (hex.length === 3 ? [...hex].map(c => c + c).join("") : hex);
    corrected = normalized !== color;
    color = normalized;
  }
  // Old decisions and stored marks retain their existing point-array format.
  if (!Object.hasOwn(mark, "geometry")) return { mark: { ...mark, color }, corrected };
  const geometry = record(mark.geometry);
  if (!geometry) throw Error("Invalid stroke");
  const { shape } = geometry;
  if (shape !== "line" && shape !== "curve" && shape !== "polygon" && shape !== "ellipse") throw Error("Choose line, curve, polygon or ellipse");
  const points = shape === "curve"
    ? [geometry.start, geometry.control, geometry.end]
    : geometry.points;
  return { mark: { shape, points, color, width: mark.width, media: mark.media, opacity: mark.opacity }, corrected };
}

/** Repair only equivalent formatting; never invent control points or clamp the artwork.
 * Save valid siblings in order. If none survive, use the existing safe rejection path. */
export function prepareDrawingStrokes(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) throw Error("Draw 1–8 strokes per action");
  const strokes: SketchStroke[] = [];
  let corrected = 0, skipped = 0, firstError: unknown;
  for (const raw of value) {
    try {
      const candidate = normalizeStroke(raw);
      strokes.push(...validateStrokes([candidate.mark]));
      if (candidate.corrected) corrected++;
    } catch (error) {
      firstError ??= error;
      skipped++;
    }
  }
  if (!strokes.length) throw firstError;
  return { strokes, corrected, skipped };
}
