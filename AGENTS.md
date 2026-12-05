# Working on Nimo’s Garden

- `web/`: Next.js site. Start with `app/world/page.tsx` for the garden and `app/api/world/` for its proxy routes.
- `world-worker/`: live simulation, Worker routes, scheduling, D1 migrations and tests. Read its local instructions before changing runtime behaviour.
- `shared/world-model/`: pure world rules used by both apps; see its README for ownership.
- `auth-worker/`: separate sign-in Worker. `research/` and `experiments/`: architecture notes and experiments, not production defaults.

Keep the web and Worker deployables independent. Fix shared rules once, in the model; don't move persistence, network calls or UI into it. Prefer feature-named modules over catch-all helpers. Preserve public API shapes, old save compatibility and current behaviour in a refactor.

Run the changed app's tests and typecheck from the repo root: `npm test --prefix world-worker`, `npm run typecheck --prefix world-worker`, and the same commands with `--prefix web` for shared or web changes. Report unrelated failures separately. Don't deploy, reset a world, change budgets or start paid experiments unless requested.
