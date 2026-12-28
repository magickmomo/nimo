# Procedural drawing groups (experimental)

Enable `DRAWING_PROGRAM_ENABLED=true` only after owner approval and a matched
provider replay. The default is off. Existing pencil/brush/eraser marks, gallery,
artwork titles, finished pages, exports and paid inspection continue unchanged.
No migrations, new dependencies, model calls, sandbox infrastructure or budget
increases. Visual review remains independently controlled by `DRAWING_FEEDBACK`.
The visual mode attaches one 240×180 PNG to the next normal Luna decision after
a committed change or explicit review. It does not call an image generator.

## Language

Generic action: `sketch / program`, target the open sketch, supply a lowercase
group ID and a source string (max 1,600 characters). The same group ID replaces
its marks in their original compositing position. Each program starts with
`at x y scale angle` (angles in degrees), or
`relative group dx dy scale angle`, resolved from a saved group's local origin.
Then one command per line:

- `let name number` defines a local numeric variable referenced as `$name`.
- `style #rrggbb width opacity` selects colour, 1–16 width and 0–1 opacity.
- `line x y ...` and `poly x y ...` draw a polyline and filled polygon.
- `curve x0 y0 c1x c1y c2x c2y x1 y1` draws a sampled cubic Bezier.
- `taper` takes the same coordinates and decreases width along the curve.
- `ellipse cx cy rx ry` draws a filled, rotatable ellipse.
- `hatch x y w h n` draws n parallel lines in a local rectangle.
- `repeat n dx dy angle` repeats the following block with incremental
  local displacement and rotation; close with `end`. Repeat nesting ≤2.

Example, a self-authored radial arrangement (not bundled as a subject preset):

```text
at 120 60 1 0
let radius 15
style #df92a8 2 1
repeat 6 0 0 60
ellipse 0 -18 8 $radius
end
style #d6ad50 1 1
ellipse 0 0 7 7
```

Save under a name such as "petals". Subsequent source commands:

- `transform x y scale angle` replaces absolute placement and re-renders.
- `remove` removes a group.
- `read` retrieves up to 400 characters of a group's recipe in the next actor
  context only; use `read offset` to continue.
- `list sketchId` lists named groups in a finished drawing.
- `copy sketchId group x y scale angle` reuses a prior finished group's recipe
  at new placement, in the chosen current group.

Relative placement is resolved once, not a live dependency. Groups are
flat ordered layers, not a hierarchical scene graph. Undo removes the final
group as a unit (or the final ordinary mark); it is not a revision-history
rewind. Replacing a group is the way to revise earlier layers.

## Bounds and persistence

No arbitrary JS, eval, imports, external requests, or access to world data.
At most 64 lines, 256 command evaluations, 16 repeat iterations, 48 marks per
group, 12 groups and 160 marks per page. All generated marks pass existing
geometry validation; out-of-canvas geometry fails atomically. Source is
stored on the group's first mark, in the existing sketch JSON, with group
identity on each member. The existing CAS write and revision history preserve
source and geometry together. Public canvas projections remove the metadata;
the owner ledger still holds the underlying authored artwork. Old data has
no group fields and renders identically.

The actor gets the small language guide and a group card only while the
program action is offered. Both drawing engines use the exact live-menu
schema during an open sketch to stay within the text budget without charging
for unavailable action schemas. This may reduce schema cache reuse during art
sessions but does not remove legal non-art actions. Outside active sketches,
the ordinary stable schema and budgets are unchanged.
Do not enable vision or the new engine until measured provider input fits
the 6,000-token limit on ordinary and fuller-menu active turns.

## Tests and replay

`npm test --prefix world-worker`, `npm run typecheck --prefix world-worker`.
The program integration test uses real actor/SQLite/renderer paths and a
scripted transport. Set `NIMO_TOKENIZER` to the local js-tiktoken ESM path to
check approximate text token counts (provider image tokens not estimated).
The existing richer profile also supports `NIMO_PROFILE_PROGRAM=true`.

For a future explicitly approved paid comparison, use the existing isolated
drawing harness with `--compare drawing-program` and an even whole-pence cap.
Both arms receive exactly the same starting snapshot, model, decision count,
feedback mode, and independent equal budgets; only program availability
differs. It saves blinded actual PNGs and report metrics. Scripted results do
not establish creativity, voluntary adoption, or paid-provider compatibility.
