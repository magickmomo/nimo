# Nimo’s decision prompt template

This note describes the compact `gpt-6-luna` decision request for the canonical `nimo-world` Worker. Use it as a reference when changing the prompt. The [decision builder](src/decision/decide.ts) defines the exact request, including conditional fields and schemas. The example below uses invented garden data.

## Request layout

1. **Instructions.** Identify Nimo, describe the garden rules, and ask for one offered tool. Include conditional guidance when applicable, such as an urgent need, intention updates, THINK, or action sequences.
2. **Current context.** Serialize one JSON object with the groups below.
3. **Visitor message, when present.** Append the reply instructions and waiting message after the context. This turn offers `reply` only.
4. **Tool schemas.** Send the legal choices as top-level `tools`. The Responses API request uses `tool_choice: "required"`, `parallel_tool_calls: false`, low reasoning effort and a maximum of 2,200 output tokens.

For Luna, the instructions, context and optional visitor block are joined with blank lines into the request’s `input` string.

| Context fields | What they show |
|---|---|
| `currentIntention`, `intentionProgress`, `pendingIntent`, `latestThinking` | Current goal, recent attempts and evidence where applicable, visitor commitment, and the latest thought or next step. A goal and a pending commitment can each be null. |
| `recentExperiences` | **Up to one event**, the newest entry after the builder’s existing filters. Each entry carries `id`, `when`, `kind`, `action` and `content`. An empty history is `[]`. |
| `recentMemories`, `retrieved` | Up to three recalled memories with evidence references, and a retrieval result when applicable. |
| `needsPercent`, `priorityMode`, `criticalNeed`, `fullnessDecayPointsPerSecond` | Fullness (and curiosity when enabled) on a 0–100 scale, priority, the critical need when present, and how quickly fullness decays. |
| `perception`, `navigation` | One-based position, visible objects, directions, visible terrain and recent navigation failures. Wildflowers appear when available. |
| `projects`, `creatorRequests`, `workspace` | Project state, up to three creator requests on ordinary live turns, and up to twelve document paths with revisions. |
| `food`, `garden`, `vending`, `sketchbook`, `oracleEncounter`, `oracleHistory` | Inventory and scene-specific state. Discovery-marker and gallery fields appear when applicable. |
| `availableActions`, `capabilityCatalogue` | Compact list of native action names and a reference to prerequisites. The top-level tool schemas define which choices and arguments are legal for this request. |

## Example context excerpt

```json
{
  "currentIntention": "Sell the turnips at the general store.",
  "citableEvidence": { "think": [101], "intention": [] },
  "pendingIntent": null,
  "latestThinking": null,
  "recentExperiences": [
    {
      "id": 101,
      "when": "2026-12-12T13:00:00.000Z",
      "kind": "tool",
      "action": "TRAVEL_OK",
      "content": "TRAVEL OK: arrived at (10, 4) after 5 steps"
    }
  ],
  "recentMemories": [],
  "needsPercent": { "fullness": 76, "curiosity": 62 },
  "perception": { "position": { "x": 11, "y": 5 } },
  "availableActions": ["sell_item"],
  "priorityMode": "normal"
}
```

Here `action: "TRAVEL_OK"` labels the **previous event**. The **next choice** is a function call to one of the offered tools. In this scene, `sell_item` is a possible call if the tool schema offers the carried crop. A quote is an intermediate result. A confirmed sale is a world outcome.

The one-event limit applies to the rendered history list. Recall, navigation, and evidence selection can still use older events. Some system events can survive the filters, so the sole entry may be diagnostic rather than a completed action. When updating this section, check what Luna would see on both a normal turn and a turn after a failure.

## Cache-friendly evidence

With `EVIDENCE_IDS_IN_CONTEXT = "true"`, eligible citation IDs appear in `citableEvidence.think` and `citableEvidence.intention` instead of the tool schemas on eligible native decision calls. An empty list offers no evidence; completing a goal still requires verified evidence. The Worker checks citations against the exact IDs shown for that request. Keeping schemas stable across evidence changes can improve prefix reuse when the action menu is otherwise unchanged. Set the flag to `"false"` to restore the previous request format.

## Updating this note

- Update the example and field list alongside changes to the [decision builder](src/decision/decide.ts) or its tool schemas. Keep examples synthetic.
- Compare whole-request input tokens on matched turns, including a turn with a fuller menu. Count instructions, context and tool schemas. Aim for 4,000–6,000 input tokens, with 6,000 as the ceiling. See the [repository prompt budget](../AGENTS.md#nimos-decision-prompt-budget).
- For history changes, check that the latest event and legitimate rest still make sense in context. When comparing behavior, track verified next steps and goal completion alongside repetition and token use.

## Lean request experiment (opt-in)

Production selects the tested lean prefix (`LEAN_WORLD_PROMPT=true`) and retains the original context (`LEAN_DECISION_CONTEXT=false`). `REST_ACTION_ENABLED=false`, `TIMED_REST=false` and `WORK_ENERGY=false` disable the optional autonomous rest action, timed pause and work energy. Rest is excluded from the offered menu, stable schema and bounded goal outcomes. `CURIOSITY_ENABLED=false` disables the artificial curiosity meter, its updates and its inclusion in the lean prompt. The public snapshot reports inactive meters as null, so the UI hides them; enabling the corresponding Worker flags restores the meters without a UI change. Natural exploration, interests and food-outcome recall remain available. Budget pauses remain independent; historical state is preserved. The other variants remain available for offline experiments. With the existing cached-world path enabled, `LEAN_WORLD_PROMPT=true` selects a shorter, source-controlled identity and world prompt instead of the private archived prose. The stable tool schema, runtime validation, model and reasoning effort remain unchanged. `LEAN_DECISION_CONTEXT=true` independently shows up to four recent events, includes active energy with other needs without duplicate energy values, rest forecasts or action-cost examples; it also limits older creator requests, Oracle questions, drawings and document listings. The dedicated rest object is omitted in lean context; actual rest outcomes remain in ordinary event history and eligibility remains in the availability menu. When timed rest and work energy are enabled, the lean world description includes only: “Energy ranges from 0 to 100. Actions can consume energy; resting restores it.” The original prompt and context remain unchanged for controls. Compare baseline, prompt-only, context-only, and combined conditions separately. Trace metadata identifies each variant. Neither flag enables paid calls or changes the live deployment by itself. Verify actual input-token usage on representative ordinary and fuller-menu turns before enabling any variant in production.


## Compact spatial context

`COMPACT_SPATIAL_CONTEXT=true` applies only to the cached-world request path. It keeps the world description and full tool catalogue unchanged. Named destination IDs remain in availability without repeating them in perception. All ordinary visible landmarks and garden plots use IDs, including those already adjacent or not currently offered for travel. Immediate directions retain object IDs and movement/inspection eligibility without repeating destination coordinates. Absolute coordinates remain for the agent's current tile, local terrain origin, and explicit coordinate-based targets (such as the separate discovery-marker mechanic or a goal endpoint). Visible wildflowers are summarized by ID, bloom count and reachability; remote patch IDs are offered as named travel destinations when the compact flag is enabled. Travel resolves the patch's actual visible walkable tile in the engine; local patches remain pickable by ID and are not offered for redundant travel. The terrain is a maximum 5×5 observed window, cropped around the current tile, and recent travel failures remain. Garden plots omit coordinates but retain their stage and crop. Production enables this flag; switching it off restores the previous spatial context. Compare against the same lean-prefix control using the same snapshot, model and budget; check action success, navigation errors, outputs, repetition and total input-token usage, including a fuller menu. No memory or non-spatial context changes.


`CONDITIONAL_ART_HISTORY=true` independently omits `sketchbook.recent` from ordinary decisions. An open sketch or an unfinished start/draw/finish sketch milestone in Nimo's own bounded goal restores the existing recent list; when neither is present it is omitted again. Sketchbook ownership, active canvas state, available tools, directly actionable gallery choices, normal event/semantic recall and explicit memory search remain unchanged. Switching the flag off restores the original always-on artwork history. This isolates one source of creative priming without suppressing drawing or adding model calls.

### Active drawing feedback

`DRAWING_FEEDBACK` selects baseline (old context), guidance (conditional
artistic process), spatial (guidance plus a deterministic composited-pixel
summary replacing endpoint-only feedback), or visual (spatial plus inline
canvas images on Luna decisions after successful draw/undo/paper/review).
The existing generic sketch review action requests a transient dashed
coordinate grid (40 px x, 30 px y); ordinary feedback never paints the grid
onto the saved work. This adds no action or extra model call. Spatial mode
works without image support and is the proposed default. Visual is opt-in
until a representative provider replay and the 6,000-token decision ceiling are checked on the final candidate. A synthetic paid replay on the original branch confirmed Luna accepted ten images (maximum 4,506 provider input tokens); the rebased candidate additionally compacts incidental active-drawing context.
The independent finished-art inspection still costs ten garden coins, now
also reserving its API charge against the existing cognition ledger.

### Expressive marks

The existing `sketch/draw` action accepts up to eight marks per turn (160
per drawing). In addition to lines and quadratic curves, polygon geometry
takes 3–24 vertices for a filled area, and ellipse geometry takes two
opposite bounding-box corners. Opacity is optional (null uses the historic
pencil/brush default), in the range 0–1, saved to hundredth precision. A
line or curve using the eraser medium paints toward the current paper
colour, with width 1–32; like other marks it is undoable and does not
delete existing geometry. A translucent polygon can be used as a wash.
All mark types use the same compositing order for review and inspection.
There is no new tool, model call, migration, or change to drawing limits.
