# World 005: Nimo's Garden

**Visitor outcome:** Come back later and find something Nimo chose to create, not a scripted sequence.

**Research objective:** Observe how the same cognitive architecture develops interests, intentions and knowledge in a small, expandable garden with meaningful economic and physical choices. Nimo is not instructed to maximise money, productivity or land ownership.

## Non-negotiable: same brain, blank slate

Carry over the existing cognitive architecture, decision-making, personality configuration, memory formation, recall, consolidation, reflection, intentions and scheduling mechanisms. Memory must work exactly as before; this is a new experience, not a redesign of the brain.

Start with empty episodic, semantic, reflective, object and historical memory stores, empty journal, no inherited intentions, plans, discoveries, conversation history or learned preferences. Do not import summaries, embeddings, cached recall context or previous-world lessons. Basic action descriptions and current observable world state are permitted; learned knowledge must arise from World 005 itself.

Use a fresh world/save namespace for all mutable cognitive and simulation state. Preserve previous worlds and their archives for human research, but never expose them to the new agent's recall or prompts. A restart of World 005 must resume its own accumulated memories, not reset them. Test both fresh initialization and persistence after restart.

## Architecture and isolation

- Nimo's brain remains world-independent. The world supplies observable state and available capabilities; the simulation engine validates and executes actions.
- World-specific layout, item catalogue, crop rules, economy and land rules belong in world configuration/domain modules, not cognition or rendering.
- The server is authoritative for state, time, inventory, transactions, plant growth and actions. Three.js is a portal into the server's world, not a second simulation. Closing the viewer must not affect Nimo.
- Keep production /world and the existing /world/lab/005 untouched during development. Use a distinct preview route, Worker binding/database, seed data and archive namespace. No automatic runs by default; begin with local scripted or capped manual turns.
- Instantiate createGardenMap from shared/world-model/garden-map-engine.ts with the separate layout; connect preview navigation, turn processing, action validation and renderer to that instance. Existing live facade and Worker bindings deliberately still target the original garden.
- Follow repository architecture and AGENTS.md guidance; keep features colocated, independently testable and avoid growing monolithic entry points.
- Keep hidden seed outcomes and other undiscovered facts server-side; do not leak them through the agent observation or action schema.

## Starting garden

Proposed initial size: 6 × 6 owned tiles, with adjacent locked tiles available for purchase. Exact dimensions and layout are playtest defaults, not final requirements. Start with a single unlockable neighbouring square if useful for the first vertical slice, then enable outward expansion.

| Object | Function |
| --- | --- |
| Shop | Buy tools, seeds and supplies; sell harvested produce |
| Vegetable patches | Four prepared plots as a proposed starting layout |
| Bench | Sit, rest and recover physical energy |
| Fruit tree | Renewable food and potential income; recovery from insolvency |
| Well | Refill watering can |
| Storage chest | Store tools, seeds and produce |
| Open grass | Space to explore, cultivate or leave untouched |
| Journal | Record experiences, discoveries and intentions using the existing system |

Leave substantial open space. Retain the existing turnip loop as a simple initial crop implementation and two candidate sapling locations for testing persistent planting choices. Starter seed and recovery provisions should prevent permanent deadlock if Nimo has no seed, standing crop or money for another packet. Do not force him to farm or expand.

## Actions versus physical tools

Basic actions: walk, inspect, pick up, drop, eat, wait, sit/rest and interact. Reuse existing actions wherever appropriate.

Gardening actions: dig/prepare soil, plant, water, harvest, remove plants and collect seeds. Economic actions: buy, sell and unlock land. Cognitive actions: reflect, remember, plan and write journal through the existing brain.

Physical objects grant capabilities dynamically. Expose only relevant available actions and validate possession, proximity, target state, resources and other preconditions server-side.

| Shop item | Capability | Illustrative price |
| --- | --- | ---: |
| Shovel | Prepare soil and remove unwanted plants | 15 |
| Seed dibber | Make planting holes and plant in prepared soil | 10 |
| Watering can | Water plants; refill at well | 10 |
| Mysterious seeds | Grow an initially unidentified plant | 3 |
| Adjacent land square | Permanently expand accessible space | 20 |

Suggested initial balance: 50 coins. Basic produce sale 5–8 coins; rare produce sale 15–25 coins. These are proposed balancing values only; reuse existing crop prices for the initial turnip prototype and settle final prices, sapling cost and land cost during playtesting.

## Plants, discovery and economy

Core loop: buy or obtain seeds → prepare soil → plant → water/grow → harvest → eat, retain, collect seeds or sell → optionally reinvest in tools or land.

Determine seed identity on the server at acquisition using reproducible randomness or equivalent deterministic rules, persist it and reveal it only at the appropriate observable growth/discovery stage. Nimo can learn from actual experiences rather than being given a species catalogue of hidden facts.

Start with turnips and a small set of common and unusual plants; possible later examples include carrots, tomatoes, potatoes, blue strawberries, moonflowers and golden berries. Species may differ by growth time, water needs, nutrition, sale value, seed yield and appearance. Support visible growth stages and a simple renewable seed source. Rare plants can have decorative or unusual properties rather than only a higher price.

Keep plant growth independent of LLM calls. Persist soil, crop state, watering, growth timestamps, inventories and land ownership. Land purchase must be atomic and idempotent: check adjacency, locked status and balance, charge exactly once, and make purchased land walkable and usable. Prevent duplicate harvests, negative balances and repeated transaction effects.

Money enables choices, not an imposed score. Maintain an insolvency recovery route (starter seed recovery and/or renewable fruit) and test that recovery does not create a profitable infinite exploit.

## Three.js viewer and visual identity

Use Three.js as the target viewer from the outset, with current character sprites or simple placeholders during the first playable slice. Keep existing sprite-based views operational; do not require finished 3D character art to test simulation mechanics.

- Small, cosy stylised garden with soft shadows, warm lighting and readable terrain.
- Instanced grass geometry with a GPU shader for wind sway and local bending around Nimo's interpolated position.
- Subtle foliage movement, visible crop growth stages and simple walk, idle and sitting animations.
- Smooth camera zoom/rotation/movement, gentle music and ambient birds/wind; cosmetic day/night cycle if scope allows.
- Use GLB/glTF assets; prototype with [Kenney Nature Kit](https://kenney.nl/assets/nature-kit) and [Quaternius Ultimate Nature Pack](https://quaternius.com/packs/ultimatenature.html). Verify individual asset licences and retain provenance. Use [Blender](https://www.blender.org/) for custom models and adaptation. Prefer distinctive custom Nimo, shop and unusual plants over modelling every generic prop.
- Rendering, animation, audio and grass effects require no LLM calls. Interpolate server movement events rather than changing authoritative coordinates in the viewer.

## Energy, autonomy and operating cost

Retain hunger, physical energy, inventory, inspection, intentions, memory consolidation, autonomous scheduling and admin controls. Keep computational budget separate from physical energy to avoid incentives to eat/rest solely to obtain more LLM calls.

Use the LLM for meaningful choices, unexpected events, intentions and journal/reflection. Deterministic execution can handle walking, waiting, plant growth, resting and routine steps within an already chosen intention. Nimo must be able to interrupt, abandon or revise a plan; do not hard-code farming as his goal. Preserve existing cognition and memory behaviour; any new execution optimisation should be independently tested and not silently replace decision-making.

Measure per-turn reads/writes, tokens and costs before enabling repeat scheduling. Separate D1 databases on the same account do not provide separate daily free read quotas. Set explicit run/budget caps for experiments and avoid rapid repetitive decision loops.

## Build and verify in this order

1. **World foundation and isolation.** Separate preview and save, initialize blank cognitive state, define small expandable layout, connect server navigation and Three.js preview. Run without production secrets and verify no live reads/writes.
2. **Garden mechanics.** Reuse turnip transactions; implement soil, physical tool gating, mysterious seeds, watering, growth, harvest and sapling placement. Verify chosen locations and crops survive reload.
3. **Economy and expansion.** Buy/sell, seed recovery, inventory validation and atomic idempotent land purchase. Verify new land remains accessible after restart and failed/retried purchases do not double-charge.
4. **Visual identity.** Replace placeholders gradually, add reactive grass, walking/idle/sitting, lighting, camera and ambient sound. Verify viewer-only effects do not affect simulation.
5. **Autonomous integration.** Connect existing brain, memory system, journal and intentions with the new capabilities; verify clean start, recall/consolidation of newly formed memories, and restart persistence. Start with capped manual turns.
6. **Observation and balancing.** Measure resource costs, test economy and deadlocks, identify repetitive behavioural loops, then consider enabling a limited schedule. Observe before expanding scope.

Acceptance checks: production isolation; zero inherited memories or journal entries; unchanged memory architecture; new memory formation and recall; action/tool preconditions; hidden seed identity; persistent planting and expansion; recoverability from zero coins; no duplicate transactions; server progress without an open browser; capped execution and measurable cost.

## Behavioural observation

Use existing action logs and passive diagnostics rather than requiring additional LLM reflections merely for measurement. Observe what Nimo buys first, whether he develops plant preferences, saves or spends, expands unprompted, forms longer-term intentions, learns from failure, rests voluntarily, writes about more than immediate needs, and chooses productive versus decorative use of land. Record discoveries and milestones as research outputs without feeding previous-world findings into his new memory.

## Postponed capabilities and later stages

These are intentionally outside the initial observation release. Keep existing implementations where practical but do not expose unavailable capabilities to Nimo until enabled.

| Capability | Rationale / later direction |
| --- | --- |
| Sketchbook and drawing | Reintroduce after observing garden behaviour without the previous drawing loops; preserve underlying implementation |
| Oracle | Defer external advice/knowledge to observe independent discovery |
| Visitor messages and interactions | Avoid external influence during baseline experiment |
| Social media posting (X/Bluesky) | Later allow voluntary sharing of discoveries, artwork or thoughts with appropriate limits |
| General object placement and decorative paths | Let Nimo arrange benches, decorations and paths himself; initial planting placement remains in scope |
| Expanded flower and rare plant catalogue | Grow aesthetic choices and non-economic motivations after basic crops work |
| Discovery events on newly unlocked land | Add surprises beyond simple land ownership once expansion is stable |
| Building construction and larger structures | Extend long-term agency after the basic garden works |
| Tool upgrades and durability | Add progression only if useful; avoid unnecessary maintenance loops |
| Functional weather and seasons | Cosmetic ambience may be initial; gameplay effects later |
| Animals | Introduce additional living systems after observing plant-based behaviour |
| Crafting | Expand what Nimo can make from harvested resources |
| Plant breeding | Enable deeper experimentation and emergent species later |
| Advanced 3D character models and animation | Start with existing character/placeholder and basic animations; refine distinctive assets over time |

Seed collection, basic long-term intentions and discovery logging are initial or incremental features, not reasons to delay the first playable slice. The shop catalogue should be extensible so later capabilities can be added without redesigning the brain.

## Scope note

This document is a design and implementation plan, not a claim that the new world is already implemented. The existing refactor does not itself create a new world, start a cron or copy memories. All suggested prices, dimensions, species and additional objects are provisional; the blank-slate cognitive state, unchanged memory architecture and server-authoritative isolation are firm requirements.

First local implementation and run instructions: [World 005 preview](WORLD_005_PREVIEW.md).
